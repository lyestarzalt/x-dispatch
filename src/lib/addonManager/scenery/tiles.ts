/**
 * One-degree scenery tiles, as X-Plane names them: `+47+008` is the square whose south-west
 * corner is 47°N 8°E. Shared by the conflict check, the coverage map and the choice of packs
 * for a flight.
 */
import type { Degrees } from '@/types/units';
import type { SceneryEntry } from '../core/types';

/** DSF tile file name: one degree of latitude and longitude, signed and zero-padded. */
const TILE_FILE = /^([+-]\d{2}[+-]\d{3})\.dsf$/i;
const TILE_NAME = /^([+-]\d{2})([+-]\d{3})$/;

/** The tile a DSF file covers, from its name; null for a file that is not a tile. */
export function tileOfDsf(fileName: string): string | null {
  return TILE_FILE.exec(fileName)?.[1] ?? null;
}

/** The tile holding a position. Latitude in [-90, 90], longitude in [-180, 180]. */
export function tileAt(latitude: Degrees, longitude: Degrees): string {
  const lat = Math.max(-90, Math.min(89, Math.floor(latitude)));
  let lon = Math.floor(longitude);
  if (lon >= 180) lon -= 360;
  if (lon < -180) lon += 360;
  const sign = (value: number) => (value < 0 ? '-' : '+');
  return `${sign(lat)}${String(Math.abs(lat)).padStart(2, '0')}${sign(lon)}${String(Math.abs(lon)).padStart(3, '0')}`;
}

/**
 * The folder a tile's file sits in under `Earth nav data`: the ten-degree square holding it,
 * named like a tile (`+43+005` is in `+40+000`). Null for a malformed name.
 */
export function tileFolder(tile: string): string | null {
  const corner = tileCorner(tile);
  if (!corner) return null;
  return tileAt(Math.floor(corner.latitude / 10) * 10, Math.floor(corner.longitude / 10) * 10);
}

/** A tile's south-west corner; null for a malformed name. */
export function tileCorner(tile: string): { latitude: Degrees; longitude: Degrees } | null {
  const match = TILE_NAME.exec(tile);
  if (!match?.[1] || !match[2]) return null;
  return { latitude: Number(match[1]), longitude: Number(match[2]) };
}

/** The distinct tiles a pack ships, in the order its files were found. */
export function packTiles(entry: SceneryEntry): string[] {
  const tiles = new Set<string>();
  for (const name of entry.classification.dsfFilenames) {
    const tile = tileOfDsf(name);
    if (tile) tiles.add(tile);
  }
  return [...tiles];
}

/** A tile and the eight around it, wrapping at the antimeridian and stopping at the poles. */
export function tileNeighbourhood(tile: string): string[] {
  const corner = tileCorner(tile);
  if (!corner) return [];
  const tiles: string[] = [];
  for (let dLat = -1; dLat <= 1; dLat++) {
    const lat = corner.latitude + dLat;
    if (lat < -90 || lat > 89) continue;
    for (let dLon = -1; dLon <= 1; dLon++) {
      tiles.push(tileAt(lat + 0.5, corner.longitude + dLon + 0.5));
    }
  }
  return tiles;
}
