import { describe, expect, it, vi } from 'vitest';

const dbState = vi.hoisted(() => ({ open: true }));

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', isPackaged: false } }));
vi.mock('@sentry/electron/main', () => ({ captureException: vi.fn(), withScope: vi.fn() }));
vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return {
    default: { ...channel, main: channel, data: channel, ipc: channel, launcher: channel },
    getLogPath: () => '/tmp/test.log',
  };
});
vi.mock('@/lib/db', async () => {
  const schema = await import('@/lib/db/schema');
  return {
    ...schema,
    closeDb: () => {
      dbState.open = false;
    },
    isDbReady: () => dbState.open,
    getDb: () => {
      if (!dbState.open) throw new Error('Database not initialized. Call initDb() first.');
      return {};
    },
  };
});

const { XPlaneDataManager } = await import('./XPlaneDataManager');

describe('XPlaneDataManager.getAirportElevation', () => {
  // X-DISPATCH-AN: closing the window on Windows closes the database while a
  // route request still waits on the oceanic tracks; the elevation lookup then
  // threw and the request was filed as an error.
  it('returns null once the database is closed', () => {
    const manager = new XPlaneDataManager();
    manager.close();
    expect(manager.getAirportElevation('OTHH')).toBeNull();
  });
});
