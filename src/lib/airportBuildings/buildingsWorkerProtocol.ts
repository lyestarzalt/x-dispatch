/**
 * Messages between the main process (`buildingsWorker.ts`) and the airport buildings worker
 * thread (`buildingsWorker.entry.ts`). Electron-free: the worker bundle includes it.
 */
import { type AirportGround, loadAirportGround } from '@/lib/airportGround/loadAirportGround';
import type { Milliseconds } from '@/types/units';
import type { AirportBuildingsRequest } from './loadAirportBuildings';
import { type AirportScene, loadAirportScene } from './loadAirportScene';

export type BuildingsWorkerRequest =
  | { id: number; kind: 'scene'; airport: AirportBuildingsRequest }
  | { id: number; kind: 'ground'; airport: AirportBuildingsRequest };

export type BuildingsWorkerReply =
  | { id: number; ok: true; kind: 'scene'; scene: AirportScene | null; builtInMs: Milliseconds }
  | { id: number; ok: true; kind: 'ground'; ground: AirportGround }
  | { id: number; ok: false; message: string };

export async function answerBuildings(
  request: BuildingsWorkerRequest
): Promise<BuildingsWorkerReply> {
  try {
    if (request.kind === 'scene') {
      const startedAt = Date.now();
      const scene = await loadAirportScene(request.airport);
      return { id: request.id, ok: true, kind: 'scene', scene, builtInMs: Date.now() - startedAt };
    }
    return {
      id: request.id,
      ok: true,
      kind: 'ground',
      ground: await loadAirportGround(request.airport),
    };
  } catch (err) {
    return {
      id: request.id,
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * The arrays of a reply that can be handed to the other thread without a copy: a scene's
 * triangles, which were made for it. Its textures may be views of a file's bytes, so they are
 * copied.
 */
export function transferable(reply: BuildingsWorkerReply): ArrayBuffer[] {
  if (!reply.ok || reply.kind !== 'scene' || !reply.scene) return [];
  const buffers = new Set<ArrayBuffer>();
  const pieces = [...reply.scene.walls, ...reply.scene.objects.flatMap((object) => object.pieces)];
  for (const part of pieces) {
    for (const array of [part.positions, part.normals, part.uvs, part.indices, part.anchors]) {
      if (!array) continue;
      if (array.buffer instanceof ArrayBuffer && array.byteLength === array.buffer.byteLength) {
        buffers.add(array.buffer);
      }
    }
  }
  return [...buffers];
}
