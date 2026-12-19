import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { errorMessage } from '@/lib/utils/errors';
import logger from '@/lib/utils/logger';
import { isRecord } from '@/lib/utils/typeGuards';
import type { Milliseconds, Seconds } from '@/types/units';
import {
  type DeviceAuthorization,
  type NavigraphTokens,
  parseDeviceAuthorization,
  parseTokenAnswer,
  pollForTokens,
  tokenClaimNames,
  usernameFromAccessToken,
} from './deviceFlow';
import type { NavigraphStatus, SignInResult, SignInStart } from './types';

/**
 * The pilot's Navigraph sign-in, kept by the main process: starts the device flow, waits for
 * the approval, and hands out a valid access token, refreshing it when it has run out.
 *
 * The access token lives in memory only. The refresh token is written to a file in the app's
 * data folder, readable by the user alone, so the pilot stays signed in between launches. It
 * is single use, so each new one is on disk before the token it came with is handed out.
 */

/** One form POST to the relay; `data` is the body whatever the status. */
export type RelayPost = (
  path: string,
  fields: Record<string, string>
) => Promise<{ data: string | null; error: string | null; statusCode?: number }>;

export interface NavigraphSessionOptions {
  /** Where the refresh token is kept between launches. */
  file: string;
  post: RelayPost;
  onChange?: (status: NavigraphStatus) => void;
  now?: () => number;
}

/** A token this close to running out is refreshed before it is used. */
const EXPIRY_MARGIN_S: Seconds = 60;

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

/** A PKCE verifier (43 characters) and its S256 challenge. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}

function abortableSleep(ms: Milliseconds, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('aborted'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class NavigraphSession {
  private readonly file: string;
  private readonly post: RelayPost;
  private readonly onChange: (status: NavigraphStatus) => void;
  private readonly now: () => number;

  private accessToken: string | null = null;
  private accessExpiresAt = 0;
  private refreshToken: string | null = null;
  private username: string | null = null;
  private loaded = false;

  private pending: {
    authorization: DeviceAuthorization;
    verifier: string;
    controller: AbortController;
  } | null = null;
  private refreshing: Promise<string | null> | null = null;
  private signInAttempt = 0;

  constructor(options: NavigraphSessionOptions) {
    this.file = options.file;
    this.post = options.post;
    this.onChange = options.onChange ?? (() => {});
    this.now = options.now ?? Date.now;
  }

  status(): NavigraphStatus {
    this.load();
    return { signedIn: this.refreshToken !== null, username: this.username };
  }

  /** Asks for the codes the pilot approves with. Any sign-in still waiting is dropped. */
  async startSignIn(): Promise<SignInStart> {
    this.cancelSignIn();
    const attempt = ++this.signInAttempt;
    const { verifier, challenge } = pkcePair();
    const startedAt = this.now();
    const result = await this.post('/device', { code_challenge: challenge });
    // A newer sign-in began while this one was asking: its codes are the ones on screen.
    if (attempt !== this.signInAttempt) return { success: false };
    const authorization = parseDeviceAuthorization(result.data);
    if (!authorization) {
      logger.main.warn(
        `Navigraph sign-in could not start after ${this.now() - startedAt}ms: ${result.error ?? 'unexpected answer'}`
      );
      return { success: false };
    }
    this.pending = { authorization, verifier, controller: new AbortController() };
    const { userCode, verificationUri, verificationUriComplete, expiresInS } = authorization;
    return { success: true, userCode, verificationUri, verificationUriComplete, expiresInS };
  }

  /** Waits for the pilot's approval of the sign-in that `startSignIn` began. */
  async completeSignIn(): Promise<SignInResult> {
    const pending = this.pending;
    if (!pending) return 'cancelled';
    const { authorization, verifier, controller } = pending;
    const outcome = await pollForTokens({
      authorization,
      signal: controller.signal,
      sleep: (ms) => abortableSleep(ms, controller.signal),
      now: this.now,
      poll: async () => {
        const result = await this.post('/token', {
          device_code: authorization.deviceCode,
          code_verifier: verifier,
        });
        return parseTokenAnswer(result.statusCode, result.data);
      },
    });
    if (this.pending === pending) this.pending = null;
    if (outcome.kind === 'signed_in') this.adopt(outcome.tokens);
    if (outcome.kind === 'error') logger.main.warn(`Navigraph sign-in failed: ${outcome.reason}`);
    return outcome.kind;
  }

  /** Stops polling: the pilot left the sign-in view. */
  cancelSignIn(): void {
    this.signInAttempt++;
    this.pending?.controller.abort();
    this.pending = null;
  }

  signOut(): void {
    this.cancelSignIn();
    this.accessToken = null;
    this.accessExpiresAt = 0;
    this.refreshToken = null;
    this.username = null;
    this.loaded = true;
    try {
      fs.rmSync(this.file, { force: true });
    } catch (err) {
      logger.main.warn(`Navigraph session file not removed: ${errorMessage(err)}`);
    }
    this.onChange(this.status());
  }

  /** A token SimBrief will accept, or null when the pilot is signed out or it cannot be renewed. */
  async getAccessToken(): Promise<string | null> {
    this.load();
    if (this.accessToken && this.now() < this.accessExpiresAt - EXPIRY_MARGIN_S * 1000) {
      return this.accessToken;
    }
    if (!this.refreshToken) return null;
    // One refresh at a time: the refresh token is single use, so a second call with the same
    // one would be refused and sign the pilot out.
    this.refreshing ??= this.refresh(this.refreshToken).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /** The API refused the token although it had not run out here: the next use refreshes. */
  discardAccessToken(): void {
    this.accessToken = null;
    this.accessExpiresAt = 0;
  }

  private async refresh(refreshToken: string): Promise<string | null> {
    const startedAt = this.now();
    const result = await this.post('/refresh', { refresh_token: refreshToken });
    const answer = parseTokenAnswer(result.statusCode, result.data);
    if (answer.kind === 'tokens') {
      this.adopt(answer.tokens);
      return answer.tokens.accessToken;
    }
    const elapsed = this.now() - startedAt;
    if (answer.kind === 'invalid_grant') {
      logger.main.warn(`Navigraph refresh token refused after ${elapsed}ms: signed out`);
      this.signOut();
      return null;
    }
    // A network failure keeps the pilot signed in; the next use tries again.
    logger.main.warn(
      `Navigraph token refresh failed in ${elapsed}ms: ${answer.kind === 'error' ? answer.reason : answer.kind}`
    );
    return null;
  }

  private adopt(tokens: NavigraphTokens): void {
    const before = this.status();
    this.refreshToken = tokens.refreshToken;
    this.username = usernameFromAccessToken(tokens.accessToken) ?? this.username;
    if (!this.username) {
      logger.main.info(
        `Navigraph access token names no account (claims: ${tokenClaimNames(tokens.accessToken).join(', ') || 'none'}; identity token: ${tokens.idToken ? tokenClaimNames(tokens.idToken).join(', ') : 'none'})`
      );
    }
    this.save();
    this.accessToken = tokens.accessToken;
    this.accessExpiresAt = this.now() + tokens.expiresInS * 1000;
    const after = this.status();
    if (before.signedIn !== after.signedIn || before.username !== after.username) {
      this.onChange(after);
    }
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
      if (isRecord(raw) && typeof raw.refreshToken === 'string' && raw.refreshToken) {
        this.refreshToken = raw.refreshToken;
        this.username = typeof raw.username === 'string' ? raw.username : null;
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.main.warn(`Navigraph session file unreadable: ${errorMessage(err)}`);
      }
    }
  }

  /** Written beside, then moved into place, so a crash never leaves half a token. */
  private save(): void {
    const temp = `${this.file}.tmp`;
    try {
      fs.writeFileSync(
        temp,
        JSON.stringify({ refreshToken: this.refreshToken, username: this.username }),
        { encoding: 'utf-8', mode: 0o600 }
      );
      fs.renameSync(temp, this.file);
    } catch (err) {
      logger.main.warn(`Navigraph session not saved: ${errorMessage(err)}`);
    }
  }
}
