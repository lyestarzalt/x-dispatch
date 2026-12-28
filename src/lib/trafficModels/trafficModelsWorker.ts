/**
 * Aircraft models for online traffic are read on a worker thread: each is an object file to
 * parse twice (gear down, gear up) and a livery to cut down, and a busy airport asks for
 * dozens at once, which on the main process would hold up every IPC call. When the worker
 * cannot start, the same work runs in-process. Main process only.
 */
import { createWorkerClient } from '@/lib/utils/workerClient';
import {
  type TrafficModelsAnswer,
  type TrafficModelsRequest,
  type TrafficModelsWorkerReply,
  answerTrafficModels,
} from './trafficModelsWorkerProtocol';

const client = createWorkerClient<TrafficModelsRequest, TrafficModelsWorkerReply>(
  'trafficModelsWorker.js',
  'traffic models'
);

/** Runs a request on the worker; `onFallback` hears why when it had to run in-process. */
export function askTrafficModels(
  request: TrafficModelsRequest,
  onFallback: (reason: string) => void
): Promise<TrafficModelsAnswer> {
  return client.ask(request).catch((err: unknown) => {
    onFallback(err instanceof Error ? err.message : String(err));
    return answerTrafficModels(request);
  });
}

export const stopTrafficModelsWorker = client.stop;
