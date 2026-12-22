/**
 * Routes on the worker thread and, when the worker fails, on the main process instead. The
 * fallback reads the main process's database, which is gone once the app is quitting: the
 * quit stops the worker and closes the database, and a route still being searched used to
 * fall back onto the closed handle (X-DISPATCH-BM).
 */
export type RouteOutcome<T> =
  | { result: T; where: 'worker' | 'in-process' }
  /** The worker failed and the database was closed: the app is quitting, nothing to route on. */
  | { result: null; where: 'closed' };

export async function routeWithFallback<T>(
  inWorker: () => Promise<T>,
  inProcess: () => T,
  databaseOpen: () => boolean,
  onWorkerFailed: (err: unknown) => void
): Promise<RouteOutcome<T>> {
  try {
    return { result: await inWorker(), where: 'worker' };
  } catch (err) {
    onWorkerFailed(err);
    if (!databaseOpen()) return { result: null, where: 'closed' };
    return { result: inProcess(), where: 'in-process' };
  }
}
