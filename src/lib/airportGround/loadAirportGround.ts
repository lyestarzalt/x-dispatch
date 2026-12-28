/**
 * Reads the ground an airport's scenery tiles paint (`drapedGround.ts`): from X-Plane's own
 * airport tiles, or from the Custom Scenery pack the airport comes from. Main process and
 * worker thread only.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tileFolder } from '@/lib/addonManager/scenery/tiles';
import { ddsMeanColor } from '@/lib/aircraftModel/dds';
import {
  type AirportBuildingsRequest,
  CUSTOM_SCENERY,
  GLOBAL_AIRPORTS,
  airportLibrary,
  buildingTiles,
  readText,
  tilePlacements,
} from '@/lib/airportBuildings/loadAirportBuildings';
import { haversineDistance } from '@/lib/utils/geomath';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import type { LinearFeature } from '@/types/apt';
import type { Degrees, Meters } from '@/types/units';
import { type DrapedGround, type GroundLook, groundFromPlacements } from './drapedGround';
import { linesFromPlacements } from './drapedLines';
import { type GroundSignMesh, signsFromPlacements } from './drapedSigns';

/**
 * How far from an add-on airport's reference point its pack's ground is taken as its own: an
 * add-on tile seldom says which airport a polygon belongs to.
 */
const PACK_REACH_M: Meters = 8000;

/** A linear colour share as two hex digits of sRGB. */
function hexShare(linear: number): string {
  const share = Math.min(1, Math.max(0, linear)) ** (1 / 2.2);
  return Math.round(share * 255)
    .toString(16)
    .padStart(2, '0');
}

/** The picture a `.pol` file tiles over the ground; null when it names none. */
export function polTexture(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const [command, file] = line.trim().split(/\s+/);
    if ((command === 'TEXTURE' || command === 'TEXTURE_NOWRAP') && file) return file;
  }
  return null;
}

/** A pack's own material as the average colour of its texture; null when that cannot be read. */
async function ownMaterial(packDir: string, name: string): Promise<GroundLook | null> {
  const file = path.resolve(packDir, name.replace(/\\/g, '/'));
  if (!file.startsWith(path.resolve(packDir) + path.sep)) return null;
  const text = await readText(file);
  const texture = text === null ? null : polTexture(text);
  if (!texture) return null;
  const stem = path.resolve(path.dirname(file), texture.replace(/\\/g, '/')).replace(/\.\w+$/, '');
  if (!stem.startsWith(path.resolve(packDir) + path.sep)) return null;
  // X-Plane takes the DDS beside a PNG when there is one; only that is read here.
  let bytes: Buffer;
  try {
    bytes = await fs.promises.readFile(`${stem}.dds`);
  } catch {
    return null;
  }
  const mean = ddsMeanColor(bytes);
  return mean ? { kind: 'color', color: `#${mean.map(hexShare).join('')}` } : null;
}

/** What an airport's scenery tiles paint on the ground beyond what apt.dat lists. */
export interface AirportGround {
  /** Pavement, grass and painted areas, in drawing order. */
  polygons: DrapedGround[];
  /** Painted lines, each with its apt.dat line code. */
  lines: LinearFeature[];
  /** Painted signs and letters, one mesh a sheet of characters. */
  signs: GroundSignMesh[];
  /** The sheets the signs are cut from, by their library name. */
  sheets: Record<string, AircraftModelTexture>;
}

export const NO_GROUND: AirportGround = { polygons: [], lines: [], signs: [], sheets: {} };

/** A library sheet's picture as X-Plane ships it; null when it cannot be read. */
async function sheetPicture(file: string): Promise<AircraftModelTexture | null> {
  const text = await readText(file);
  const texture = text === null ? null : polTexture(text);
  if (!texture) return null;
  const stem = path.resolve(path.dirname(file), texture.replace(/\\/g, '/')).replace(/\.\w+$/, '');
  try {
    return { format: 'dds', data: await fs.promises.readFile(`${stem}.dds`) };
  } catch {
    return null;
  }
}

/**
 * What an airport's tiles paint over the terrain. Empty when its tile is missing or paints
 * nothing.
 */
export async function loadAirportGround(request: AirportBuildingsRequest): Promise<AirportGround> {
  const packDir = request.pack
    ? path.join(request.xplanePath, CUSTOM_SCENERY, path.basename(request.pack))
    : null;
  const ofAirport = (tagged: string | null, longitude: Degrees, latitude: Degrees): boolean => {
    if (tagged !== null || !packDir) return tagged === request.icao;
    return (
      haversineDistance(request.latitude, request.longitude, latitude, longitude) <= PACK_REACH_M
    );
  };
  const found: AirportGround = { polygons: [], lines: [], signs: [], sheets: {} };
  for (const tile of buildingTiles(request.latitude, request.longitude)) {
    const folder = tileFolder(tile);
    if (!folder) continue;
    const placements = await tilePlacements(
      packDir
        ? path.join(packDir, 'Earth nav data', folder, `${tile}.dsf`)
        : path.join(request.xplanePath, GLOBAL_AIRPORTS, folder, `${tile}.dsf`)
    );
    if (!placements) continue;
    // A pack's own materials are read first, each once, so the pure part stays synchronous.
    const own = new Map<string, GroundLook | null>();
    if (packDir) {
      const used = new Set(placements.polygons.map((polygon) => polygon.definition));
      for (const definition of used) {
        const name = placements.polygonNames[definition] ?? '';
        if (!name.toLowerCase().endsWith('.pol') || name.replace(/\\/g, '/').startsWith('lib/')) {
          continue;
        }
        own.set(name, await ownMaterial(packDir, name));
      }
    }
    found.polygons.push(
      ...groundFromPlacements(placements, ofAirport, (name) => own.get(name) ?? null)
    );
    found.lines.push(...linesFromPlacements(placements, ofAirport));
    found.signs.push(...signsFromPlacements(placements, ofAirport));
  }
  if (found.signs.length > 0) {
    const library = await airportLibrary(request.xplanePath);
    for (const { sheet } of found.signs) {
      if (found.sheets[sheet]) continue;
      const file = library.get(sheet);
      const picture = file ? await sheetPicture(file) : null;
      if (picture) found.sheets[sheet] = picture;
    }
    // A sign whose sheet cannot be read has nothing to show.
    found.signs = found.signs.filter(({ sheet }) => found.sheets[sheet]);
  }
  return found;
}
