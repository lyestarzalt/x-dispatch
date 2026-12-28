/**
 * The main process's end of a worker thread that answers numbered requests: one worker for the
 * session, started on the first request from a bundle beside `main.js`. A worker that fails
 * before ever answering (a missing bundle) is not tried again this session, so the caller can
 * fall back to doing the work in-process. Main process only.
 */
import * as path from 'path';
import { Worker } from 'worker_threads';

/** What every reply carries: the request's number and whether it worked. */
export type WorkerReply = { id: number; ok: true } | { id: number; ok: false; message: string };

export interface WorkerClient<Request, Reply extends WorkerReply> {
  /** Rejects when the worker fails, cannot start, or answers `ok: false`. */
  ask: (request: Request) => Promise<Reply & { ok: true }>;
  /** Why the worker is off for this session, or null while it can still be used. */
  unavailable: () => string | null;
  stop: () => Promise<void>;
}

/** `bundle` is the worker's file name beside `main.js`; `label` names it in failures. */
export function createWorkerClient<Request extends object, Reply extends WorkerReply>(
  bundle: string,
  label: string
): WorkerClient<Request, Reply> {
  let worker: Worker | null = null;
  let unavailable: string | null = null;
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (reply: Reply & { ok: true }) => void; reject: (error: Error) => void }
  >();

  const start = (): Worker => {
    const started = new Worker(path.join(__dirname, bundle));
    // Never what keeps the app running: quitting does not wait for it.
    started.unref();
    let answered = false;
    const fail = (reason: string) => {
      if (worker === started) worker = null;
      if (!answered) unavailable = reason;
      for (const request of pending.values()) request.reject(new Error(reason));
      pending.clear();
    };
    started.on('message', (reply: Reply) => {
      answered = true;
      const request = pending.get(reply.id);
      if (!request) return;
      pending.delete(reply.id);
      if (reply.ok) request.resolve(reply as Reply & { ok: true });
      else request.reject(new Error(reply.message));
    });
    started.on('error', (err) => fail(err instanceof Error ? err.message : String(err)));
    started.on('exit', (code) => fail(`${label} worker exited with code ${code}`));
    return started;
  };

  return {
    ask(request) {
      if (unavailable) return Promise.reject(new Error(unavailable));
      worker ??= start();
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker?.postMessage({ ...request, id });
      });
    },
    unavailable: () => unavailable,
    async stop() {
      const running = worker;
      worker = null;
      if (running) await running.terminate();
    },
  };
}
