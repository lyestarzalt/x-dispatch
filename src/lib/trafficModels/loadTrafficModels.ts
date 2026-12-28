/**
 * The multiplayer model packages on this computer (the ones a pilot client such as xPilot,
 * LiveTraffic, swift or Altitude installed), found and read for the map. Main process only.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { trimDdsToSize } from '@/lib/aircraftModel/dds';
import { type Obj8Model, parseObj8 } from '@/lib/aircraftModel/obj8';
import { compactGeometry } from '@/lib/airportBuildings/compactGeometry';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import { type ModelIndex, type ModelMatch, indexModels, matchModel } from './matchModel';
import {
  type TrafficModel,
  type TrafficModelPiece,
  type WantedModel,
  parseTrafficModelKey,
} from './types';
import { type XsbAircraft, parseXsbAircraft } from './xsbAircraft';

const INDEX_FILE = 'xsb_aircraft.txt';
/** How deep under a folder an index file is looked for, as LiveTraffic does. */
const SEARCH_DEPTH = 5;
/** The long side a livery is cut down to: about 350 KB on the graphics card. */
export const TRAFFIC_TEXTURE_PX = 512;
/** The dataref the packages turn their landing gear by: 1 is down, 0 is up. */
const GEAR_DATAREF = 'libxplanemp/controls/gear_ratio';

/**
 * Every folder a pilot client installs model packages to under an X-Plane folder, whichever
 * network it flies on: each plugin's `Resources/CSL` (xPilot, LiveTraffic, XSquawkBox), a
 * plugin's own `CSL` folder (X-IvAp), a plugin folder named for its models (IVAO's
 * `IVAO_CSL`), and `Custom Data/CSL`, which swift suggests. `extra` is a folder of the
 * pilot's own, looked in first.
 */
export async function trafficModelRoots(
  xplanePath: string,
  extra?: string | null
): Promise<string[]> {
  const roots: string[] = extra ? [extra] : [];
  const plugins = path.join(xplanePath, 'Resources', 'plugins');
  const names = await fs.readdir(plugins).catch(() => [] as string[]);
  for (const name of names) {
    if (/csl/i.test(name)) roots.push(path.join(plugins, name));
    else roots.push(path.join(plugins, name, 'Resources', 'CSL'), path.join(plugins, name, 'CSL'));
  }
  roots.push(path.join(xplanePath, 'Custom Data', 'CSL'));
  return roots;
}

async function findIndexFiles(dir: string, depth: number, found: string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  if (entries.some((entry) => entry.name === INDEX_FILE)) {
    found.push(path.join(dir, INDEX_FILE));
    return;
  }
  if (depth === 0) return;
  for (const entry of entries) {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      await findIndexFiles(path.join(dir, entry.name), depth - 1, found);
    }
  }
}

/** A model with the folder of the package its object file is in. */
interface FoundModel extends XsbAircraft {
  objectFile: string;
}

export interface TrafficModelLibrary {
  index: ModelIndex;
  models: Map<string, FoundModel>;
}

/** Reads every package index under the folders given. An archive unpacked in parts, each
 * with the whole index, gives each model once: where its object file really is. */
export async function readTrafficModelLibrary(
  roots: readonly string[]
): Promise<TrafficModelLibrary> {
  const files: string[] = [];
  for (const root of roots) await findIndexFiles(root, SEARCH_DEPTH, files);
  const packages = await Promise.all(
    files.map(async (file) => ({
      dir: path.dirname(file),
      ...parseXsbAircraft(await fs.readFile(file, 'latin1').catch(() => '')),
    }))
  );
  // A package's files are reached by its export name; several folders may share one.
  const folders = new Map<string, string[]>();
  for (const { exportName, dir } of packages) {
    if (exportName) folders.set(exportName, [...(folders.get(exportName) ?? []), dir]);
  }
  const models = new Map<string, FoundModel>();
  for (const { aircraft } of packages) {
    for (const entry of aircraft) {
      if (models.has(entry.id) || !entry.object) continue;
      for (const dir of folders.get(entry.object.exportName) ?? []) {
        const objectFile = path.join(dir, entry.object.path);
        // Nothing outside the package folder, whatever the index says.
        if (path.relative(dir, objectFile).startsWith('..')) continue;
        if (
          await fs.stat(objectFile).then(
            (s) => s.isFile(),
            () => false
          )
        ) {
          models.set(entry.id, { ...entry, objectFile });
          break;
        }
      }
    }
  }
  return { index: indexModels([...models.values()]), models };
}

/** The model for each type and airline asked, as the key the window loads it by. */
export function matchTrafficModels(
  library: TrafficModelLibrary,
  wanted: readonly WantedModel[]
): (ModelMatch | null)[] {
  return wanted.map(([type, airline]) => matchModel(library.index, type, airline));
}

function pieces(model: Obj8Model, liftM: Meters): TrafficModelPiece[] {
  return model.meshes
    .filter((mesh) => !mesh.draped && mesh.positions.length > 0)
    .map((mesh) => {
      const positions = Float32Array.from(mesh.positions);
      for (let i = 1; i < positions.length; i += 3) positions[i] = (positions[i] ?? 0) + liftM;
      return {
        ...compactGeometry(positions, mesh.normals, mesh.uvs),
        doubleSided: mesh.doubleSided,
        cutoff: mesh.blend.cutoff,
      };
    });
}

function longestSide(parts: readonly TrafficModelPiece[]): Meters {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of parts) {
    for (let i = 0; i < positions.length; i++) {
      const value = positions[i] ?? 0;
      low[i % 3] = Math.min(low[i % 3] ?? value, value);
      high[i % 3] = Math.max(high[i % 3] ?? value, value);
    }
  }
  return Math.max(0, ...high.map((value, axis) => value - (low[axis] ?? value)));
}

/** A livery beside its object, whichever of DDS and PNG the package ships. */
async function readTexture(dir: string, name: string | null): Promise<AircraftModelTexture | null> {
  if (!name) return null;
  const stem = name.replace(/\.(png|dds)$/i, '');
  for (const format of ['dds', 'png'] as const) {
    const file = path.join(dir, `${stem}.${format}`);
    if (path.relative(dir, file).startsWith('..')) return null;
    const bytes = await fs.readFile(file).catch(() => null);
    if (!bytes) continue;
    const data = new Uint8Array(bytes);
    return { format, data: format === 'dds' ? trimDdsToSize(data, TRAFFIC_TEXTURE_PX) : data };
  }
  return null;
}

/** Reads one model by the key `trafficModelKey` gives; null when it cannot be read. */
export async function loadTrafficModel(
  library: TrafficModelLibrary,
  key: string
): Promise<TrafficModel | null> {
  const { id, painted } = parseTrafficModelKey(key);
  const found = library.models.get(id);
  if (!found) return null;
  const text = await fs.readFile(found.objectFile, 'latin1').catch(() => null);
  if (text === null) return null;
  const posed = (gear: number): Obj8Model => parseObj8(text, { values: { [GEAR_DATAREF]: gear } });
  const down = posed(1);
  const gearDown = pieces(down, found.vertOffsetM);
  if (gearDown.length === 0) return null;
  const dir = path.dirname(found.objectFile);
  return {
    gearDown,
    gearUp: pieces(posed(0), found.vertOffsetM),
    texture: painted ? await readTexture(dir, found.texture ?? down.header.texture) : null,
    sizeM: longestSide(gearDown),
  };
}
