/**
 * Where the buildings X-Plane puts on an airport are read from, for the map. They are not in
 * apt.dat: the airport's scenery tile (`Global Scenery/Global Airports`) places them, as
 * facades (an outline and a height) and as objects from X-Plane's airport library (a position
 * and a heading). What is shared by the readers of those tiles is here: the tiles, the
 * libraries and the ground an object covers.
 *
 * Electron-free and logger-free: it runs on a worker thread.
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseLibraryExports } from '@/lib/addonManager/scenery/libraryTxt';
import { tileAt } from '@/lib/addonManager/scenery/tiles';
import { parseAgp } from '@/lib/aircraftModel/agp';
import { parseObj8 } from '@/lib/aircraftModel/obj8';
import { type DsfPlacements, parseDsfPlacements } from '@/lib/parsers/dsf/placements';
import type { Degrees } from '@/types/units';
import type { FieldObject } from './fieldObjects';
import { type Footprint, mergeFootprints, objectFootprint } from './footprint';
import type { AirportJetway } from './jetways';

export const GLOBAL_AIRPORTS = path.join('Global Scenery', 'Global Airports', 'Earth nav data');
export const CUSTOM_SCENERY = 'Custom Scenery';
/** The folder of X-Plane's own libraries, one folder each. */
export const DEFAULT_SCENERY = path.join('Resources', 'default scenery');
export const AIRPORT_LIBRARY = path.join(DEFAULT_SCENERY, 'airport scenery');
/** An airport near a tile's edge may have buildings in the next tile: this far is looked at. */
const EDGE_REACH_DEG: Degrees = 0.05;
/** Tiles kept decoded: enough to go back and forth between two airports. */
const TILE_CACHE_LIMIT = 4;

export interface AirportBuildingsRequest {
  xplanePath: string;
  icao: string;
  latitude: Degrees;
  longitude: Degrees;
  /**
   * The Custom Scenery folder the airport comes from, for the scene built whole; left out for
   * one of X-Plane's own.
   */
  pack?: string;
  /** The airport's jet bridges from apt.dat, for the scene built whole. */
  jetways?: AirportJetway[];
  /** Its windsocks, beacon, PAPIs and radio aids, which X-Plane places itself. */
  fieldObjects?: FieldObject[];
}

const tileCache = new Map<string, { key: string; placements: DsfPlacements | null }>();
/** The airport library's virtual paths, each with the first file it stands for. */
let library: { root: string; files: Map<string, string> } | null = null;
/** A model's footprint by file; null for one that is unreadable or has nothing standing. */
const footprints = new Map<string, Footprint | null>();

export async function readText(file: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

export async function tilePlacements(file: string): Promise<DsfPlacements | null> {
  let key: string;
  try {
    const stat = await fs.promises.stat(file);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {
    return null;
  }
  const cached = tileCache.get(file);
  if (cached?.key === key) return cached.placements;
  let placements: DsfPlacements | null;
  try {
    // X-Plane's own airport tiles are not compressed; one that is reads as "not a DSF".
    placements = parseDsfPlacements(await fs.promises.readFile(file));
  } catch {
    placements = null;
  }
  if (tileCache.size >= TILE_CACHE_LIMIT) {
    const oldest = tileCache.keys().next().value;
    if (oldest !== undefined) tileCache.delete(oldest);
  }
  tileCache.set(file, { key, placements });
  return placements;
}

export async function airportLibrary(xplanePath: string): Promise<Map<string, string>> {
  const root = path.join(xplanePath, DEFAULT_SCENERY);
  if (library?.root === root) return library.files;
  const files = new Map<string, string>();
  // An airport also places street lamps and city buildings, which other libraries hold; the
  // airport library is read first so its own pieces win.
  const others = await fs.promises
    .readdir(root)
    .then((names) => names.sort())
    .catch((): string[] => []);
  const airportFolder = path.basename(AIRPORT_LIBRARY);
  for (const folder of [airportFolder, ...others.filter((name) => name !== airportFolder)]) {
    const text = await readText(path.join(root, folder, 'library.txt'));
    for (const entry of text ? parseLibraryExports(text) : []) {
      // Where a path has several files X-Plane picks one at random; they share a size.
      if (!files.has(entry.virtualPath)) {
        files.set(entry.virtualPath, path.join(root, folder, entry.file));
      }
    }
  }
  library = { root, files };
  return files;
}

let customLibrary: { root: string; files: Map<string, string> } | null = null;

/**
 * Every library path an add-on airport may name: the libraries in Custom Scenery (a pack's
 * own, and the shared ones packs rely on) before X-Plane's.
 */
export async function sceneryLibrary(xplanePath: string): Promise<Map<string, string>> {
  const root = path.join(xplanePath, CUSTOM_SCENERY);
  if (customLibrary?.root === root) return customLibrary.files;
  const files = new Map<string, string>();
  const packs = await fs.promises
    .readdir(root)
    .then((names) => names.sort())
    .catch((): string[] => []);
  for (const pack of packs) {
    const text = await readText(path.join(root, pack, 'library.txt'));
    for (const entry of text ? parseLibraryExports(text) : []) {
      if (!files.has(entry.virtualPath)) {
        files.set(entry.virtualPath, path.join(root, pack, entry.file));
      }
    }
  }
  for (const [virtualPath, file] of await airportLibrary(xplanePath)) {
    if (!files.has(virtualPath)) files.set(virtualPath, file);
  }
  customLibrary = { root, files };
  return files;
}

async function objFootprint(file: string): Promise<Footprint | null> {
  const text = await readText(file);
  if (text === null) return null;
  try {
    return objectFootprint(parseObj8(text));
  } catch {
    return null;
  }
}

/** A library piece's footprint: an object's own, or the hull of everything an `.agp` places. */
export async function footprintOf(
  file: string,
  files: Map<string, string>
): Promise<Footprint | null> {
  const known = footprints.get(file);
  if (known !== undefined) return known;
  let footprint: Footprint | null;
  if (file.toLowerCase().endsWith('.agp')) {
    const text = await readText(file);
    const parts = [];
    for (const placed of text ? parseAgp(text) : []) {
      const inner = placed.object.startsWith('lib/')
        ? files.get(placed.object)
        : path.join(path.dirname(file), placed.object);
      // An assembly inside an assembly does not occur in the airport library.
      if (!inner || inner.toLowerCase().endsWith('.agp')) continue;
      const part = await footprintOf(inner, files);
      if (!part) continue;
      parts.push({
        footprint: part,
        x: placed.x,
        z: placed.z,
        raised: placed.height,
        heading: placed.heading,
      });
    }
    footprint = mergeFootprints(parts);
  } else {
    footprint = await objFootprint(file);
  }
  footprints.set(file, footprint);
  return footprint;
}

/** The tiles that may hold an airport's buildings: its own and any within reach of its edges. */
export function buildingTiles(latitude: Degrees, longitude: Degrees): string[] {
  const tiles = new Set<string>();
  for (const dLat of [0, -EDGE_REACH_DEG, EDGE_REACH_DEG]) {
    for (const dLon of [0, -EDGE_REACH_DEG, EDGE_REACH_DEG]) {
      tiles.add(tileAt(latitude + dLat, longitude + dLon));
    }
  }
  return [...tiles];
}
