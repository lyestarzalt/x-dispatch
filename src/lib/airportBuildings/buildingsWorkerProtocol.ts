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
 * The arrays of a reply that are handed to the other thread without a copy: a scene's triangles
 * and the bytes of its textures. Nothing in the worker reads either again once the reply is
 * posted. What is copied instead is written into the one message, and an add-on airport's
 * pictures made that message ask for 2.86 GB at once and took the app down (X-DISPATCH-C6).
 * An array that is a view of a larger buffer is still copied: the rest of that buffer is not
 * the reply's to give away.
 */
export function transferable(reply: BuildingsWorkerReply): ArrayBuffer[] {
  if (!reply.ok || reply.kind !== 'scene' || !reply.scene) return [];
  const buffers = new Set<ArrayBuffer>();
  const take = (array: ArrayBufferView | null | undefined): void => {
    if (!array) return;
    if (array.buffer instanceof ArrayBuffer && array.byteLength === array.buffer.byteLength) {
      buffers.add(array.buffer);
    }
  };
  const pieces = [...reply.scene.walls, ...reply.scene.objects.flatMap((object) => object.pieces)];
  for (const part of pieces) {
    for (const array of [part.positions, part.normals, part.uvs, part.indices, part.anchors]) {
      take(array);
    }
  }
  for (const texture of Object.values(reply.scene.textures)) take(texture.data);
  return [...buffers];
}
