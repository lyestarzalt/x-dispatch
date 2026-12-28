/**
 * An airport's buildings are read on a worker thread: a big hub's scenery tile is a megabyte
 * of packed coordinates and a few hundred 3D models to measure, which on the main process
 * would hold up every IPC call while an airport opens.
 *
 * One worker lives for the session, started on the first request, so it keeps what it has
 * decoded. It is `buildingsWorker.entry.ts`, built by Forge as `buildingsWorker.js` beside
 * `main.js` and started from there by path. A worker that fails before ever answering (a
 * missing bundle) is not tried again this session; the caller then reads in-process.
 */
import * as path from 'path';
import { Worker } from 'worker_threads';
import { type AirportGround, NO_GROUND } from '@/lib/airportGround/loadAirportGround';
import type { BuildingsWorkerReply, BuildingsWorkerRequest } from './buildingsWorkerProtocol';
import type { AirportBuildingsRequest } from './loadAirportBuildings';
import type { AirportScene } from './loadAirportScene';
import type { AirportBuilding } from './types';

interface Pending {
  resolve: (reply: BuildingsWorkerReply & { ok: true }) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let unavailable: string | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

/** Why the worker is off for this session, or null while it can still be used. */
export function buildingsWorkerUnavailable(): string | null {
  return unavailable;
}

function start(): Worker {
  const started = new Worker(path.join(__dirname, 'buildingsWorker.js'));
  // Never what keeps the app running: quitting does not wait for a tile.
  started.unref();
  let answered = false;
  const fail = (reason: string) => {
    if (worker === started) worker = null;
    if (!answered) unavailable = reason;
    for (const request of pending.values()) request.reject(new Error(reason));
    pending.clear();
  };
  started.on('message', (reply: BuildingsWorkerReply) => {
    answered = true;
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.ok) request.resolve(reply);
    else request.reject(new Error(reply.message));
  });
  started.on('error', (err) => fail(err instanceof Error ? err.message : String(err)));
  started.on('exit', (code) => fail(`airport buildings worker exited with code ${code}`));
  return started;
}

function ask(
  request: Omit<BuildingsWorkerRequest, 'id'>
): Promise<BuildingsWorkerReply & { ok: true }> {
  if (unavailable) return Promise.reject(new Error(unavailable));
  worker ??= start();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker?.postMessage({ ...request, id });
  });
}

/** Building outlines, read on the worker. Rejects when the worker fails or the read throws. */
export async function airportBuildingsInWorker(
  airport: AirportBuildingsRequest
): Promise<AirportBuilding[]> {
  const reply = await ask({ kind: 'outlines', airport });
  return reply.kind === 'outlines' ? reply.buildings : [];
}

/** The textured buildings, built on the worker. Rejects when the worker fails. */
export async function airportSceneInWorker(
  airport: AirportBuildingsRequest
): Promise<AirportScene | null> {
  const reply = await ask({ kind: 'scene', airport });
  return reply.kind === 'scene' ? reply.scene : null;
}

/** The ground the airport's tiles paint, read on the worker. Rejects when the worker fails. */
export async function airportGroundInWorker(
  airport: AirportBuildingsRequest
): Promise<AirportGround> {
  const reply = await ask({ kind: 'ground', airport });
  return reply.kind === 'ground' ? reply.ground : NO_GROUND;
}

export async function stopBuildingsWorker(): Promise<void> {
  const running = worker;
  worker = null;
  if (running) await running.terminate();
}
