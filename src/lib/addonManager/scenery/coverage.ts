/**
 * Scenery coverage for the map: one square per one-degree tile, saying which packs ship it
 * and whether two terrain packs fight over it. Pure, so the layer only draws.
 */
import { type SceneryEntry, SceneryPriority } from '../core/types';
import { packTiles, tileCorner } from './tiles';

/** What a tile's square is coloured by: the heaviest kind of pack that covers it. */
export type CoverageKind = 'mesh' | 'overlay' | 'airport';

export interface CoverageTile {
  tile: string;
  kind: CoverageKind;
  /** Packs that ship the tile, in scenery_packs.ini order. */
  packs: string[];
  /** Two or more enabled terrain packs ship it; X-Plane draws only the first. */
  overlap: boolean;
  /** Every pack on the tile is switched off. */
  allOff: boolean;
}

const MESH_TIERS = new Set([SceneryPriority.Mesh, SceneryPriority.AirportMesh]);
const KIND_RANK: Record<CoverageKind, number> = { airport: 0, overlay: 1, mesh: 2 };

function kindOf(priority: SceneryPriority): CoverageKind {
  if (MESH_TIERS.has(priority)) return 'mesh';
  if (priority === SceneryPriority.Overlay) return 'overlay';
  return 'airport';
}

/**
 * The tiles covered by `entries`, or by the one pack named in `only`. `priorityOf` gives the
 * tier a pack shows under, so a pack the pilot re-filed is drawn as they filed it.
 */
export function coverageTiles(
  entries: SceneryEntry[],
  priorityOf: (entry: SceneryEntry) => SceneryPriority = (entry) => entry.priority,
  only: string | null = null
): CoverageTile[] {
  const byTile = new Map<string, { entry: SceneryEntry; kind: CoverageKind }[]>();
  for (const entry of entries) {
    if (entry.isGlobalAirports || (only !== null && entry.folderName !== only)) continue;
    const kind = kindOf(priorityOf(entry));
    for (const tile of packTiles(entry)) {
      const list = byTile.get(tile) ?? [];
      list.push({ entry, kind });
      byTile.set(tile, list);
    }
  }
  const tiles: CoverageTile[] = [];
  for (const [tile, covering] of byTile) {
    let kind: CoverageKind = 'airport';
    for (const item of covering) if (KIND_RANK[item.kind] > KIND_RANK[kind]) kind = item.kind;
    const enabledMesh = covering.filter((item) => item.kind === 'mesh' && item.entry.enabled);
    tiles.push({
      tile,
      kind,
      packs: covering.map((item) => item.entry.folderName),
      overlap: enabledMesh.length > 1,
      allOff: covering.every((item) => !item.entry.enabled),
    });
  }
  return tiles;
}

/** Most pack names a square's hover text lists before it says how many more there are. */
const MAX_LISTED_PACKS = 6;

/** The tiles as map squares. Properties are flat, since MapLibre hands them back as strings. */
export function coverageGeoJSON(tiles: CoverageTile[]): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  for (const tile of tiles) {
    const corner = tileCorner(tile.tile);
    if (!corner) continue;
    const { latitude: lat, longitude: lon } = corner;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [lon, lat],
            [lon + 1, lat],
            [lon + 1, lat + 1],
            [lon, lat + 1],
            [lon, lat],
          ],
        ],
      },
      properties: {
        tile: tile.tile,
        kind: tile.kind,
        overlap: tile.overlap,
        allOff: tile.allOff,
        count: tile.packs.length,
        packs: tile.packs.slice(0, MAX_LISTED_PACKS).join('\n'),
        more: Math.max(0, tile.packs.length - MAX_LISTED_PACKS),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** `[west, south, east, north]` around the tiles, or null when there are none. */
export function coverageBounds(tiles: CoverageTile[]): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const tile of tiles) {
    const corner = tileCorner(tile.tile);
    if (!corner) continue;
    west = Math.min(west, corner.longitude);
    south = Math.min(south, corner.latitude);
    east = Math.max(east, corner.longitude + 1);
    north = Math.max(north, corner.latitude + 1);
  }
  return Number.isFinite(west) ? [west, south, east, north] : null;
}
