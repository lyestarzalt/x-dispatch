/**
 * The traffic models worker thread. Built as its own bundle (`trafficModelsWorker.js`, a Forge
 * Vite build entry beside `main.js`) and started by `trafficModelsWorker.ts`, the only module
 * that talks to it. It keeps the package indexes it has read.
 *
 * Electron and the logger cannot load on a worker thread: nothing imported here may pull them
 * in.
 */
import { parentPort } from 'worker_threads';
import {
  type TrafficModelsWorkerReply,
  type TrafficModelsWorkerRequest,
  answerTrafficModels,
  transferable,
} from './trafficModelsWorkerProtocol';

parentPort?.on('message', (request: TrafficModelsWorkerRequest) => {
  void answerTrafficModels(request)
    .then(
      (answer): TrafficModelsWorkerReply => ({ id: request.id, ok: true, ...answer }),
      (err: unknown): TrafficModelsWorkerReply => ({
        id: request.id,
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      })
    )
    .then((reply) => parentPort?.postMessage(reply, transferable(reply)));
});
