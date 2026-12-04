/**
 * The auto-route worker thread. Built as its own bundle (`autoRouteWorker.js`, a Forge Vite
 * build entry beside `main.js`) and started by `autoRouteWorker.ts`, the only module that talks
 * to it. It opens its own connection to the navdata database, which runs in WAL mode so this
 * reader never blocks the main process, keeps the airway segments between requests, and
 * answers each request with `answerAutoRoute`.
 *
 * Electron and the logger cannot load on a worker thread: nothing imported here may pull them
 * in. If the database ever moves to `locking_mode = EXCLUSIVE` (see `initDb`), this second
 * connection stops working and the main process falls back to routing in-process.
 */
import { parentPort, workerData } from 'worker_threads';
import { drizzleNodeSqlite, openSqlite } from '@/lib/db/client';
import * as schema from '@/lib/db/schema';
import { routerDataOn } from '@/lib/xplaneServices/dataService/navdata/routerQueries';
import {
  type AutoRouteWorkerData,
  type AutoRouteWorkerRequest,
  answerAutoRoute,
} from './autoRouteWorkerProtocol';

const { dbPath } = workerData as AutoRouteWorkerData;
const sqlite = openSqlite(dbPath);
// This connection only reads; the main process owns every write.
sqlite.exec('PRAGMA query_only = ON;');
const data = routerDataOn(drizzleNodeSqlite(sqlite, schema));

parentPort?.on('message', (request: AutoRouteWorkerRequest) => {
  parentPort?.postMessage(answerAutoRoute(request, data));
});
