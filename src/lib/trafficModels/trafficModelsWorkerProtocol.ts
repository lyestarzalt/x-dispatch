/**
 * Messages between the main process (`trafficModelsWorker.ts`) and the traffic models worker
 * thread (`trafficModelsWorker.entry.ts`), and the work itself, which the main process runs
 * in-process when the worker cannot start. Electron-free: the worker bundle includes it.
 */
import {
  type TrafficModelLibrary,
  loadTrafficModel,
  matchTrafficModels,
  readTrafficModelLibrary,
} from './loadTrafficModels';
import type { ModelMatch } from './matchModel';
import type { TrafficModel, WantedModel } from './types';

export type TrafficModelsRequest =
  | { kind: 'match'; roots: string[]; wanted: WantedModel[] }
  | { kind: 'model'; roots: string[]; key: string };

export type TrafficModelsWorkerRequest = TrafficModelsRequest & { id: number };

export type TrafficModelsAnswer =
  /** `models` is how many models the installed packages hold in all. */
  | { kind: 'match'; matches: (ModelMatch | null)[]; models: number }
  | { kind: 'model'; model: TrafficModel | null };

export type TrafficModelsWorkerReply =
  ({ id: number; ok: true } & TrafficModelsAnswer) | { id: number; ok: false; message: string };

// The packages' indexes are read once for each set of folders and kept: 1,500 models take
// 60 ms to index, and they change only when the pilot installs a package.
const libraries = new Map<string, Promise<TrafficModelLibrary>>();

function libraryFor(roots: readonly string[]): Promise<TrafficModelLibrary> {
  const key = roots.join('\n');
  let library = libraries.get(key);
  if (!library) {
    library = readTrafficModelLibrary(roots);
    libraries.set(key, library);
  }
  return library;
}

export async function answerTrafficModels(
  request: TrafficModelsRequest
): Promise<TrafficModelsAnswer> {
  const library = await libraryFor(request.roots);
  return request.kind === 'match'
    ? {
        kind: 'match',
        matches: matchTrafficModels(library, request.wanted),
        models: library.models.size,
      }
    : { kind: 'model', model: await loadTrafficModel(library, request.key) };
}

/** The triangles of a model reply, made for it, so they cross threads without a copy. */
export function transferable(reply: TrafficModelsWorkerReply): ArrayBuffer[] {
  if (!reply.ok || reply.kind !== 'model' || !reply.model) return [];
  const buffers = new Set<ArrayBuffer>();
  for (const part of [...reply.model.gearDown, ...reply.model.gearUp]) {
    for (const array of [part.positions, part.normals, part.uvs, part.indices]) {
      if (array.buffer instanceof ArrayBuffer && array.byteLength === array.buffer.byteLength) {
        buffers.add(array.buffer);
      }
    }
  }
  return [...buffers];
}
