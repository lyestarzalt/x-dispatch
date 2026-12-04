/**
 * Messages between the main process (`autoRouteWorker.ts`) and the auto-route worker thread
 * (`autoRouteWorker.entry.ts`), and the worker's answer to one request. Electron-free: the
 * worker bundle includes it.
 */
import { type AutoRouteInput, type RouterData, autoRouteWith } from './autoRouter';
import type { OceanicTrack } from './oceanicTracks';
import type { AutoRouteResult } from './types';

/** Passed once, when the worker starts. */
export interface AutoRouteWorkerData {
  dbPath: string;
}

export interface AutoRouteWorkerRequest {
  id: number;
  /** The router input; `trace` cannot cross threads, the lines come back in the reply. */
  input: Omit<AutoRouteInput, 'trace'>;
  /** The NAT tracks the router may use, chosen by the main process, which holds the feed. */
  tracks: OceanicTrack[];
}

export type AutoRouteWorkerReply =
  | { id: number; ok: true; result: AutoRouteResult | null; trace: string[] }
  | { id: number; ok: false; message: string };

export function answerAutoRoute(
  request: AutoRouteWorkerRequest,
  data: RouterData
): AutoRouteWorkerReply {
  const trace: string[] = [];
  try {
    const result = autoRouteWith(
      { ...request.input, trace: (line) => trace.push(line) },
      data,
      request.tracks
    );
    return { id: request.id, ok: true, result, trace };
  } catch (err) {
    return {
      id: request.id,
      ok: false,
      message: err instanceof Error ? (err.stack ?? err.message) : String(err),
    };
  }
}
