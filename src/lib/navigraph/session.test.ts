import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigraphSession, type RelayPost, pkcePair } from './session';

vi.mock('@/lib/utils/logger', () => ({
  default: { main: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } },
}));

const DEVICE = {
  device_code: 'device-code-1',
  user_code: 'THRGZFC6',
  verification_uri: 'https://navigraph.com/code',
  verification_uri_complete:
    'https://identity.api.navigraph.com/code/default.aspx?user_code=THRGZFC6',
  expires_in: 1800,
  interval: 5,
};

const jwt = (name: string) =>
  `h.${Buffer.from(JSON.stringify({ preferred_username: name })).toString('base64url')}.s`;
const tokens = (n: number, name = 'navigatorx') => ({
  statusCode: 200,
  error: null,
  data: JSON.stringify({
    access_token: jwt(name),
    refresh_token: `refresh-${n}`,
    expires_in: 3600,
  }),
});
const oauthError = (error: string) => ({
  statusCode: 400,
  error: 'HTTP 400',
  data: JSON.stringify({ error }),
});

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'navigraph-session-'));
  file = path.join(dir, 'navigraph-session.json');
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A relay that answers each path from a queue and records what it was sent. */
function relay(answers: Record<string, Awaited<ReturnType<RelayPost>>[]>) {
  const calls: { path: string; fields: Record<string, string> }[] = [];
  const post: RelayPost = async (p, fields) => {
    calls.push({ path: p, fields });
    return answers[p]?.shift() ?? { statusCode: 502, error: 'HTTP 502', data: null };
  };
  return { post, calls };
}

const deviceAnswer = { statusCode: 200, error: null, data: JSON.stringify(DEVICE) };

describe('pkcePair', () => {
  it('makes a 43-character verifier and its S256 challenge', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });
});

describe('NavigraphSession sign-in', () => {
  it('signs in once the pilot approves, and keeps only the refresh token on disk', async () => {
    const { post, calls } = relay({
      '/device': [deviceAnswer],
      '/token': [oauthError('authorization_pending'), tokens(1)],
    });
    const onChange = vi.fn();
    const session = new NavigraphSession({ file, post, onChange });

    const start = await session.startSignIn();
    expect(start).toEqual({
      success: true,
      userCode: 'THRGZFC6',
      verificationUri: DEVICE.verification_uri,
      verificationUriComplete: DEVICE.verification_uri_complete,
      expiresInS: 1800,
    });

    const done = session.completeSignIn();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await done).toBe('signed_in');

    // The verifier sent with the poll matches the challenge the sign-in started with.
    const challenge = calls[0]!.fields.code_challenge;
    const poll = calls[1]!.fields;
    expect(poll.device_code).toBe('device-code-1');
    expect(createHash('sha256').update(poll.code_verifier!).digest('base64url')).toBe(challenge);

    expect(session.status()).toEqual({ signedIn: true, username: 'navigatorx' });
    expect(onChange).toHaveBeenCalledWith({ signedIn: true, username: 'navigatorx' });
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({
      refreshToken: 'refresh-1',
      username: 'navigatorx',
    });
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(await session.getAccessToken()).toBe(jwt('navigatorx'));
  });

  it('stops polling when the pilot leaves the sign-in view', async () => {
    const { post, calls } = relay({ '/device': [deviceAnswer] });
    const session = new NavigraphSession({ file, post });
    await session.startSignIn();
    const done = session.completeSignIn();
    session.cancelSignIn();
    expect(await done).toBe('cancelled');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls.filter((c) => c.path === '/token')).toHaveLength(0);
    expect(session.status().signedIn).toBe(false);
  });

  it('reports a denial and stays signed out', async () => {
    const { post } = relay({
      '/device': [deviceAnswer],
      '/token': [oauthError('access_denied')],
    });
    const session = new NavigraphSession({ file, post });
    await session.startSignIn();
    const done = session.completeSignIn();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await done).toBe('denied');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('fails to start when the relay cannot be reached', async () => {
    const session = new NavigraphSession({ file, post: relay({}).post });
    expect(await session.startSignIn()).toEqual({ success: false });
    expect(await session.completeSignIn()).toBe('cancelled');
  });
});

describe('NavigraphSession tokens', () => {
  const saved = (n: number) =>
    fs.writeFileSync(
      file,
      JSON.stringify({ refreshToken: `refresh-${n}`, username: 'navigatorx' })
    );

  it('is signed in after a restart and refreshes on first use', async () => {
    saved(1);
    const { post, calls } = relay({ '/refresh': [tokens(2)] });
    const session = new NavigraphSession({ file, post });
    expect(session.status()).toEqual({ signedIn: true, username: 'navigatorx' });
    expect(await session.getAccessToken()).toBe(jwt('navigatorx'));
    expect(calls).toEqual([{ path: '/refresh', fields: { refresh_token: 'refresh-1' } }]);
    // The refresh token is single use: the new one replaced it on disk.
    expect(JSON.parse(fs.readFileSync(file, 'utf-8')).refreshToken).toBe('refresh-2');
  });

  it('refreshes once for callers that ask at the same time', async () => {
    saved(1);
    const { post, calls } = relay({ '/refresh': [tokens(2)] });
    const session = new NavigraphSession({ file, post });
    const [a, b] = await Promise.all([session.getAccessToken(), session.getAccessToken()]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(1);
  });

  it('reuses the token until it is about to run out, then refreshes with the newest one', async () => {
    saved(1);
    const { post, calls } = relay({ '/refresh': [tokens(2), tokens(3)] });
    let clock = 1_000_000;
    const session = new NavigraphSession({ file, post, now: () => clock });
    await session.getAccessToken();
    clock += 3_500_000;
    await session.getAccessToken();
    expect(calls).toHaveLength(1);
    clock += 50_000;
    await session.getAccessToken();
    expect(calls[1]!.fields.refresh_token).toBe('refresh-2');
  });

  it('signs out when the refresh token is refused', async () => {
    saved(1);
    const { post } = relay({ '/refresh': [oauthError('invalid_grant')] });
    const onChange = vi.fn();
    const session = new NavigraphSession({ file, post, onChange });
    expect(await session.getAccessToken()).toBeNull();
    expect(session.status().signedIn).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(onChange).toHaveBeenCalledWith({ signedIn: false, username: null });
  });

  it('stays signed in when the refresh fails on the network', async () => {
    saved(1);
    const { post } = relay({ '/refresh': [] });
    const session = new NavigraphSession({ file, post });
    expect(await session.getAccessToken()).toBeNull();
    expect(session.status().signedIn).toBe(true);
    expect(JSON.parse(fs.readFileSync(file, 'utf-8')).refreshToken).toBe('refresh-1');
  });

  it('forgets everything on sign out', async () => {
    saved(1);
    const { post, calls } = relay({ '/refresh': [tokens(2)] });
    const session = new NavigraphSession({ file, post });
    await session.getAccessToken();
    session.signOut();
    expect(fs.existsSync(file)).toBe(false);
    expect(await session.getAccessToken()).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
