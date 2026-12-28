/**
 * The airport buildings worker thread. Built as its own bundle (`buildingsWorker.js`, a Forge
 * Vite build entry beside `main.js`) and started by `buildingsWorker.ts`, the only module that
 * talks to it. It keeps the scenery tiles it has decoded and the library pieces it has
 * measured between airports.
 *
 * Electron and the logger cannot load on a worker thread: nothing imported here may pull them
 * in.
 */
import { parentPort } from 'worker_threads';
import {
  type BuildingsWorkerRequest,
  answerBuildings,
  transferable,
} from './buildingsWorkerProtocol';

parentPort?.on('message', (request: BuildingsWorkerRequest) => {
  void answerBuildings(request).then((reply) =>
    parentPort?.postMessage(reply, transferable(reply))
  );
});
