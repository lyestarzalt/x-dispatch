import { describe, expect, it } from 'vitest';
import {
  type TokenAnswer,
  parseDeviceAuthorization,
  parseTokenAnswer,
  pollForTokens,
  usernameFromAccessToken,
} from './deviceFlow';

// The answer shown in Navigraph's device flow documentation.
const DEVICE_ANSWER = JSON.stringify({
  device_code: 'kGUXxCuykgN0MV4PrsyARH360sfGrPZ8',
  verification_uri: 'https://navigraph.com/code',
  verification_uri_complete:
    'https://identity.api.navigraph.com/code/default.aspx?user_code=THRGZFC6',
  user_code: 'THRGZFC6',
  expires_in: 1800,
  interval: 5,
});

const TOKENS = { accessToken: 'a.b.c', refreshToken: 'r1', expiresInS: 3600 };

describe('parseDeviceAuthorization', () => {
  it('reads the documented answer', () => {
    expect(parseDeviceAuthorization(DEVICE_ANSWER)).toEqual({
      deviceCode: 'kGUXxCuykgN0MV4PrsyARH360sfGrPZ8',
      userCode: 'THRGZFC6',
      verificationUri: 'https://navigraph.com/code',
      verificationUriComplete:
        'https://identity.api.navigraph.com/code/default.aspx?user_code=THRGZFC6',
      expiresInS: 1800,
      intervalS: 5,
    });
  });

  it('refuses an answer that points anywhere but Navigraph', () => {
    const elsewhere = JSON.stringify({
      ...JSON.parse(DEVICE_ANSWER),
      verification_uri_complete: 'https://navigraph.com.example.org/code?user_code=X',
    });
    expect(parseDeviceAuthorization(elsewhere)).toBeNull();
    const plainHttp = JSON.stringify({
      ...JSON.parse(DEVICE_ANSWER),
      verification_uri: 'http://navigraph.com/code',
    });
    expect(parseDeviceAuthorization(plainHttp)).toBeNull();
  });

  it('refuses an error body, HTML or nothing', () => {
    expect(parseDeviceAuthorization('{"error":"invalid_client"}')).toBeNull();
    expect(parseDeviceAuthorization('<html>')).toBeNull();
    expect(parseDeviceAuthorization(null)).toBeNull();
  });
});

describe('parseTokenAnswer', () => {
  it('reads tokens on 200', () => {
    const body = JSON.stringify({
      access_token: 'a.b.c',
      expires_in: 3600,
      token_type: 'Bearer',
      refresh_token: 'r1',
    });
    expect(parseTokenAnswer(200, body)).toEqual({ kind: 'tokens', tokens: TOKENS });
  });

  it.each([
    ['authorization_pending', 'pending'],
    ['slow_down', 'slow_down'],
    ['access_denied', 'denied'],
    ['expired_token', 'expired'],
    ['invalid_grant', 'invalid_grant'],
  ])('maps %s to %s', (error, kind) => {
    expect(parseTokenAnswer(400, JSON.stringify({ error }))).toEqual({ kind });
  });

  it('reports anything else as an error with its reason', () => {
    expect(parseTokenAnswer(400, '{"error":"invalid_client"}')).toEqual({
      kind: 'error',
      reason: 'invalid_client',
    });
    expect(parseTokenAnswer(502, null)).toEqual({ kind: 'error', reason: 'HTTP 502' });
    expect(parseTokenAnswer(200, '{"access_token":"a.b.c"}').kind).toBe('error');
  });
});

describe('usernameFromAccessToken', () => {
  const token = (claims: object) =>
    `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

  it('reads the account name', () => {
    expect(usernameFromAccessToken(token({ preferred_username: 'navigatorx' }))).toBe('navigatorx');
    expect(usernameFromAccessToken(token({ preferred_username: 'Zoë' }))).toBe('Zoë');
  });

  it('is null for anything that is not a token with a name', () => {
    expect(usernameFromAccessToken(token({ sub: '1' }))).toBeNull();
    expect(usernameFromAccessToken('opaque')).toBeNull();
    expect(usernameFromAccessToken('a.!!!.c')).toBeNull();
  });
});

describe('pollForTokens', () => {
  /** A clock the fake sleep advances, and the waits that were asked for. */
  function harness(answers: TokenAnswer[], expiresInS = 1800) {
    let clock = 0;
    const waits: number[] = [];
    const controller = new AbortController();
    let polls = 0;
    const run = () =>
      pollForTokens({
        authorization: { expiresInS, intervalS: 5 },
        poll: async () => answers[polls++] ?? { kind: 'pending' },
        sleep: async (ms) => {
          waits.push(ms);
          clock += ms;
        },
        signal: controller.signal,
        now: () => clock,
      });
    return { run, waits, controller, polls: () => polls };
  }

  it('waits the interval before the first poll and between polls', async () => {
    const h = harness([{ kind: 'pending' }, { kind: 'tokens', tokens: TOKENS }]);
    expect(await h.run()).toEqual({ kind: 'signed_in', tokens: TOKENS });
    expect(h.waits).toEqual([5000, 5000]);
  });

  it('adds five seconds for good on every slow_down', async () => {
    const h = harness([
      { kind: 'slow_down' },
      { kind: 'pending' },
      { kind: 'slow_down' },
      { kind: 'tokens', tokens: TOKENS },
    ]);
    await h.run();
    expect(h.waits).toEqual([5000, 10000, 10000, 15000]);
  });

  it('stops on a denial and on an expired code', async () => {
    expect(await harness([{ kind: 'denied' }]).run()).toEqual({ kind: 'denied' });
    expect(await harness([{ kind: 'expired' }]).run()).toEqual({ kind: 'expired' });
  });

  it('expires by its own clock without another poll', async () => {
    const h = harness([], 12);
    expect(await h.run()).toEqual({ kind: 'expired' });
    expect(h.polls()).toBe(2);
  });

  it('stops without polling once aborted', async () => {
    const h = harness([]);
    h.controller.abort();
    expect(await h.run()).toEqual({ kind: 'cancelled' });
    expect(h.polls()).toBe(0);
  });

  it('rides out two failed calls and gives up on the third in a row', async () => {
    const error: TokenAnswer = { kind: 'error', reason: 'Timeout' };
    const recovered = harness([error, error, { kind: 'tokens', tokens: TOKENS }]);
    expect((await recovered.run()).kind).toBe('signed_in');
    const failed = harness([error, error, error]);
    expect(await failed.run()).toEqual({ kind: 'error', reason: 'Timeout' });
  });
});
