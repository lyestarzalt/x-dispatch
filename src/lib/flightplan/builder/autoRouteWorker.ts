/**
 * Auto-routing runs on a worker thread: a long ocean crossing builds a graph of tens of
 * thousands of fixes, and on the main process that froze every IPC call, and the window
 * with it, for one to two seconds.
 *
 * One worker lives for the session, started on the first request, so it keeps the airway
 * segments and its compiled code between plans. It is `autoRouteWorker.entry.ts`, built by
 * Forge as `autoRouteWorker.js` beside `main.js` and started from there by path. A worker
 * that fails before ever answering (a missing bundle, a database it cannot open) is not
 * tried again this session; the caller then routes in-process.
 */
import * as path from 'path';
import { Worker } from 'worker_threads';
import type {
  AutoRouteWorkerData,
  AutoRouteWorkerReply,
  AutoRouteWorkerRequest,
} from './autoRouteWorkerProtocol';
import type { AutoRouteInput } from './autoRouter';
import type { OceanicTrack } from './oceanicTracks';
import type { AutoRouteResult } from './types';

export interface WorkerRoute {
  result: AutoRouteResult | null;
  /** One line per router pass, for the main log. */
  trace: string[];
}

interface Pending {
  resolve: (route: WorkerRoute) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let unavailable: string | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

/** The built worker file, next to the main bundle. */
export function autoRouteWorkerPath(): string {
  return path.join(__dirname, 'autoRouteWorker.js');
}

/** Why the worker is off for this session, or null while it can still be used. */
export function autoRouteWorkerUnavailable(): string | null {
  return unavailable;
}

function start(dbPath: string): Worker {
  const started = new Worker(autoRouteWorkerPath(), {
    workerData: { dbPath } satisfies AutoRouteWorkerData,
  });
  // Never what keeps the app running: quitting does not wait for a plan.
  started.unref();
  let answered = false;
  const fail = (reason: string) => {
    if (worker === started) worker = null;
    if (!answered) unavailable = reason;
    for (const request of pending.values()) request.reject(new Error(reason));
    pending.clear();
  };
  started.on('message', (reply: AutoRouteWorkerReply) => {
    answered = true;
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.ok) request.resolve({ result: reply.result, trace: reply.trace });
    else request.reject(new Error(reply.message));
  });
  started.on('error', (err) => fail(err instanceof Error ? err.message : String(err)));
  started.on('exit', (code) => fail(`auto-route worker exited with code ${code}`));
  return started;
}

/** Routes on the worker. Rejects when the worker fails or the router throws. */
export function autoRouteInWorker(
  dbPath: string,
  input: Omit<AutoRouteInput, 'trace'>,
  tracks: OceanicTrack[]
): Promise<WorkerRoute> {
  if (unavailable) return Promise.reject(new Error(unavailable));
  worker ??= start(dbPath);
  const id = nextId++;
  const request: AutoRouteWorkerRequest = { id, input, tracks };
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage(request);
  });
}

/** Stops the worker, at quit, before the main process closes the database. */
export async function stopAutoRouteWorker(): Promise<void> {
  const running = worker;
  worker = null;
  if (running) await running.terminate();
}
