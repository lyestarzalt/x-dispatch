import { isRecord } from '@/lib/utils/typeGuards';
import type { Milliseconds, Seconds } from '@/types/units';

/**
 * Navigraph sign-in by the OAuth device flow (RFC 8628): what the identity server answers,
 * and the polling that waits for the pilot to approve in a browser. No Electron or network
 * here; the main process supplies the calls.
 *
 * The app never talks to Navigraph's identity server directly. Navigraph requires the client
 * secret on every call, so each request goes to the relay on x-dispatch.app, which adds the
 * client ID and secret and forwards it.
 */

/** What the pilot needs to approve the sign-in, and what the app polls with. */
export interface DeviceAuthorization {
  deviceCode: string;
  /** The short code the pilot types at `verificationUri`. */
  userCode: string;
  verificationUri: string;
  /** The same address with the code already filled in. */
  verificationUriComplete: string;
  /** How long the codes stay valid. */
  expiresInS: Seconds;
  /** The pause the server asks for between two polls. */
  intervalS: Seconds;
}

export interface NavigraphTokens {
  accessToken: string;
  /** Single use: every refresh returns a new one that replaces it. */
  refreshToken: string;
  expiresInS: Seconds;
  /** The OpenID identity token, when the answer has one: who signed in. */
  idToken?: string;
}

/** One answer of the token endpoint, during sign-in or on a refresh. */
export type TokenAnswer =
  | { kind: 'tokens'; tokens: NavigraphTokens }
  | { kind: 'pending' }
  | { kind: 'slow_down' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  /** The refresh token is no longer accepted: the pilot has to sign in again. */
  | { kind: 'invalid_grant' }
  | { kind: 'error'; reason: string };

/** How a sign-in ended. `cancelled` is the pilot leaving the sign-in view. */
export type SignInOutcome =
  | { kind: 'signed_in'; tokens: NavigraphTokens }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: string };

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const positive = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;

function parseJson(body: string | null): Record<string, unknown> | null {
  if (!body) return null;
  try {
    const raw: unknown = JSON.parse(body);
    return isRecord(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** Only Navigraph's own pages are shown or opened, whatever the answer says. */
function isNavigraphUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'navigraph.com' || url.hostname.endsWith('.navigraph.com'))
    );
  } catch {
    return false;
  }
}

/** The device authorization answer, or null when it is not one. */
export function parseDeviceAuthorization(body: string | null): DeviceAuthorization | null {
  const raw = parseJson(body);
  if (!raw) return null;
  const deviceCode = str(raw.device_code);
  const userCode = str(raw.user_code);
  const verificationUri = str(raw.verification_uri);
  const verificationUriComplete = str(raw.verification_uri_complete);
  if (!deviceCode || !userCode) return null;
  if (!isNavigraphUrl(verificationUri) || !isNavigraphUrl(verificationUriComplete)) return null;
  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete,
    expiresInS: positive(raw.expires_in, 1800),
    intervalS: positive(raw.interval, 5),
  };
}

/** A token endpoint answer: tokens on 200, otherwise the OAuth error it names. */
export function parseTokenAnswer(statusCode: number | undefined, body: string | null): TokenAnswer {
  const raw = parseJson(body);
  if (statusCode === 200 && raw) {
    const accessToken = str(raw.access_token);
    const refreshToken = str(raw.refresh_token);
    if (accessToken && refreshToken) {
      return {
        kind: 'tokens',
        tokens: {
          accessToken,
          refreshToken,
          expiresInS: positive(raw.expires_in, 3600),
          ...(str(raw.id_token) && { idToken: str(raw.id_token) }),
        },
      };
    }
    return { kind: 'error', reason: 'token answer without tokens' };
  }
  switch (str(raw?.error)) {
    case 'authorization_pending':
      return { kind: 'pending' };
    case 'slow_down':
      return { kind: 'slow_down' };
    case 'access_denied':
      return { kind: 'denied' };
    case 'expired_token':
      return { kind: 'expired' };
    case 'invalid_grant':
      return { kind: 'invalid_grant' };
    default:
      return { kind: 'error', reason: str(raw?.error) || `HTTP ${statusCode ?? '?'}` };
  }
}

/**
 * The account name inside an access token, for "Signed in as". Read without checking the
 * signature: it is only ever shown, never trusted.
 */
export function usernameFromAccessToken(accessToken: string): string | null {
  const claims = tokenClaims(accessToken);
  return claims ? str(claims.preferred_username) || str(claims.name) || null : null;
}

/** The claims of a JWT, unverified; null when the token is not one. */
function tokenClaims(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const claims: unknown = JSON.parse(decodeURIComponent(escape(json)));
    return isRecord(claims) ? claims : null;
  } catch {
    return null;
  }
}

/** The names of a token's claims, never their values: for a log line. */
export function tokenClaimNames(token: string): string[] {
  return Object.keys(tokenClaims(token) ?? {});
}

/** A failed network call is tried again this many times in a row before the sign-in gives up. */
const MAX_CONSECUTIVE_ERRORS = 3;

export interface PollOptions {
  authorization: Pick<DeviceAuthorization, 'expiresInS' | 'intervalS'>;
  /** One call to the token endpoint. */
  poll: () => Promise<TokenAnswer>;
  /** Waits, and rejects or resolves early when the signal aborts. */
  sleep: (ms: Milliseconds) => Promise<void>;
  signal: AbortSignal;
  now?: () => number;
}

/**
 * Polls until the pilot approves, denies, the codes expire or the signal aborts. Waits the
 * server's interval before each call and adds five seconds for good on every `slow_down`,
 * as the flow requires.
 */
export async function pollForTokens({
  authorization,
  poll,
  sleep,
  signal,
  now = Date.now,
}: PollOptions): Promise<SignInOutcome> {
  const deadline = now() + authorization.expiresInS * 1000;
  let intervalS = authorization.intervalS;
  let errors = 0;

  while (true) {
    try {
      await sleep(intervalS * 1000);
    } catch {
      // An aborted wait; the check below reports it.
    }
    if (signal.aborted) return { kind: 'cancelled' };
    if (now() >= deadline) return { kind: 'expired' };

    const answer = await poll();
    if (signal.aborted) return { kind: 'cancelled' };
    switch (answer.kind) {
      case 'tokens':
        return { kind: 'signed_in', tokens: answer.tokens };
      case 'pending':
        errors = 0;
        break;
      case 'slow_down':
        errors = 0;
        intervalS += 5;
        break;
      case 'denied':
        return { kind: 'denied' };
      case 'expired':
        return { kind: 'expired' };
      case 'invalid_grant':
        return { kind: 'error', reason: 'invalid_grant' };
      case 'error':
        errors += 1;
        if (errors >= MAX_CONSECUTIVE_ERRORS) return { kind: 'error', reason: answer.reason };
        break;
    }
  }
}
