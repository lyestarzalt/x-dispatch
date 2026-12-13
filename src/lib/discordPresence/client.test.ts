import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESENCE_OFF } from './activity';
import { DiscordPresence, type PresenceActivity, type PresenceConnection } from './client';

const STARTED_AT_MS = 1_700_000_000_000;
const RETRY_MS = 30_000;

interface FakeConnection extends PresenceConnection {
  activities: PresenceActivity[];
  cleared: number;
  destroyed: number;
  /** Discord quits. */
  drop: () => void;
}

/** A Discord that is running or not; every connection made is kept for the assertions. */
function fakeDiscord() {
  const connections: FakeConnection[] = [];
  const discord = {
    running: true,
    connections,
    createConnection: (): PresenceConnection => {
      let onDisconnected: () => void = () => undefined;
      const connection: FakeConnection = {
        activities: [],
        cleared: 0,
        destroyed: 0,
        connect: () => (discord.running ? Promise.resolve() : Promise.reject(new Error('ENOENT'))),
        setActivity: (activity) => {
          connection.activities.push(activity);
          return Promise.resolve();
        },
        clearActivity: () => {
          connection.cleared += 1;
          return Promise.resolve();
        },
        destroy: () => {
          connection.destroyed += 1;
          return Promise.resolve();
        },
        onDisconnected: (callback) => {
          onDisconnected = callback;
        },
        drop: () => onDisconnected(),
      };
      connections.push(connection);
      return connection;
    },
  };
  return discord;
}

function setup() {
  const discord = fakeDiscord();
  const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const presence = new DiscordPresence({
    startedAtMs: STARTED_AT_MS,
    createConnection: discord.createConnection,
    log,
  });
  return { discord, log, presence };
}

/** Lets the awaited connect and the calls chained on it settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('DiscordPresence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not look for Discord until the presence is turned on', async () => {
    const { discord } = setup();
    await settle();
    expect(discord.connections).toHaveLength(0);
  });

  it('shows the app with the session start and both links', async () => {
    const { discord, presence } = setup();
    presence.set({ enabled: true });
    await settle();
    expect(discord.connections[0]!.activities).toEqual([
      {
        startTimestamp: STARTED_AT_MS,
        buttons: [
          { label: 'Get X-Dispatch', url: 'https://x-dispatch.app/' },
          { label: 'Join the Discord', url: 'https://discord.gg/76UYpxXWW7' },
        ],
        instance: false,
      },
    ]);
  });

  it('updates the lines on the open connection when the flight changes', async () => {
    const { discord, presence } = setup();
    presence.set({ enabled: true });
    await settle();
    presence.set({ enabled: true, details: 'EHAM to EGLL', state: 'B738' });
    presence.set({ enabled: true, details: 'EHAM to EGLL', state: 'B738' });
    expect(discord.connections).toHaveLength(1);
    expect(discord.connections[0]!.activities).toHaveLength(2);
    expect(discord.connections[0]!.activities[1]).toMatchObject({
      details: 'EHAM to EGLL',
      state: 'B738',
    });
  });

  it('keeps looking every 30 s while Discord is not running, and logs that once', async () => {
    const { discord, log, presence } = setup();
    discord.running = false;
    presence.set({ enabled: true });
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(discord.connections).toHaveLength(2);
    expect(log.debug).toHaveBeenCalledTimes(1);
    expect(log.warn).not.toHaveBeenCalled();

    discord.running = true;
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(discord.connections[2]!.activities).toHaveLength(1);
  });

  it('finds Discord again after it quits', async () => {
    const { discord, presence } = setup();
    presence.set({ enabled: true, state: 'B738' });
    await settle();
    discord.connections[0]!.drop();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(discord.connections).toHaveLength(2);
    expect(discord.connections[1]!.activities[0]).toMatchObject({ state: 'B738' });
  });

  it('clears the activity, closes the connection and stops looking when turned off', async () => {
    const { discord, presence } = setup();
    presence.set({ enabled: true });
    await settle();
    presence.set(PRESENCE_OFF);
    await settle();
    expect(discord.connections[0]!.cleared).toBe(1);
    expect(discord.connections[0]!.destroyed).toBe(1);
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2);
    expect(discord.connections).toHaveLength(1);
  });

  it('stops looking when turned off while Discord is not running', async () => {
    const { discord, presence } = setup();
    discord.running = false;
    presence.set({ enabled: true });
    await settle();
    presence.set(PRESENCE_OFF);
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2);
    expect(discord.connections).toHaveLength(1);
  });

  it('closes the connection on quit and ignores anything after', async () => {
    const { discord, presence } = setup();
    presence.set({ enabled: true });
    await settle();
    presence.dispose();
    presence.set({ enabled: true, state: 'B738' });
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(discord.connections).toHaveLength(1);
    expect(discord.connections[0]!.destroyed).toBe(1);
    expect(discord.connections[0]!.activities).toHaveLength(1);
  });
});
