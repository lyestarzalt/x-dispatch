import { describe, expect, it, vi } from 'vitest';
import { routeWithFallback } from './autoRouteFallback';

describe('routeWithFallback', () => {
  it('routes on the worker when it answers, without touching the main process', async () => {
    const inProcess = vi.fn(() => 'main');
    const outcome = await routeWithFallback(
      async () => 'worker',
      inProcess,
      () => true,
      () => undefined
    );
    expect(outcome).toEqual({ result: 'worker', where: 'worker' });
    expect(inProcess).not.toHaveBeenCalled();
  });

  it('routes on the main process when the worker cannot start', async () => {
    const failed = vi.fn();
    const outcome = await routeWithFallback(
      async () => {
        throw new Error('worker did not start');
      },
      () => 'main',
      () => true,
      failed
    );
    expect(outcome).toEqual({ result: 'main', where: 'in-process' });
    expect(failed).toHaveBeenCalledOnce();
  });

  // X-DISPATCH-BM: quitting on Windows stops the worker and closes the database while a
  // search runs; the fallback then threw "Database not initialized" into Sentry.
  it('gives up quietly when the worker stopped because the app is quitting', async () => {
    const inProcess = vi.fn(() => {
      throw new Error('Database not initialized. Call initDb() first.');
    });
    const outcome = await routeWithFallback(
      async () => {
        throw new Error('worker terminated');
      },
      inProcess,
      () => false,
      () => undefined
    );
    expect(outcome).toEqual({ result: null, where: 'closed' });
    expect(inProcess).not.toHaveBeenCalled();
  });

  it('still reports a fallback that fails for another reason', async () => {
    await expect(
      routeWithFallback(
        async () => {
          throw new Error('worker did not start');
        },
        () => {
          throw new Error('graph too large');
        },
        () => true,
        () => undefined
      )
    ).rejects.toThrow('graph too large');
  });
});
