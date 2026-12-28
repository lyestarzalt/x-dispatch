/**
 * The ground an airport's scenery tile paints over the terrain: draped polygons (`.pol`), which
 * apt.dat does not list. Scenery artists lay aprons and taxiways this way and leave the apt.dat
 * pavement transparent, so without them such an airport has no ground on the map.
 *
 * Kept: pavement, grass and soil, and painted areas. Left out: polygons mapped to one picture
 * (aerial photos, painted signs and letters), X-Plane's flattening marker and its terrain
 * patches, which have no surface of their own to show.
 */
import { PathParser } from '@/lib/parsers/apt/pathParser';
import type { DsfPlacements, DsfPolygonPlacement } from '@/lib/parsers/dsf/placements';
import type { LonLatPath, LonLatPolygon } from '@/types/geo';
import type { Degrees } from '@/types/units';

/** The colours X-Plane's painted areas come in. */
export type GroundPaint = 'white' | 'yellow' | 'red' | 'green' | 'blue' | 'black';

/** What a draped polygon is drawn as. */
export type GroundLook =
  /** An apt.dat surface code: the map's own colour and grain for it. */
  | { kind: 'surface'; surface: number }
  /** A painted area; `hatched` for a safety area, which is stripes and not solid paint. */
  | { kind: 'paint'; paint: GroundPaint; hatched: boolean }
  /** A pack's own material, by the average colour of its texture (`#rrggbb`). */
  | { kind: 'color'; color: string };

export interface DrapedGround {
  coordinates: LonLatPath;
  holes?: LonLatPolygon;
  look: GroundLook;
}

/** A draped polygon with this parameter carries its own texture coordinates at every corner. */
const MAPPED_TO_PICTURE = 65535;

/**
 * Asphalt codes by shade (lightest first) and look, and concrete ones, as apt.dat numbers
 * them: the same pavements X-Plane's library names by folder and file.
 */
const ASPHALT = [
  { strips: 20, patched: 21, plain: 22, worn: 23 },
  { strips: 1, patched: 24, plain: 25, worn: 26 },
  { strips: 27, patched: 28, plain: 29, worn: 30 },
  { strips: 31, patched: 32, plain: 33, worn: 34 },
  { strips: 35, patched: 36, plain: 37, worn: 38 },
] as const;
const CONCRETE = [
  { new: 50, dirty: 51, worn: 52 },
  { new: 2, dirty: 53, worn: 54 },
  { new: 55, dirty: 56, worn: 57 },
] as const;
const ASPHALT_SHADE: Readonly<Record<string, number>> = { _L: 0, '': 1, _D: 2, _D2: 3, _D3: 4 };
const CONCRETE_SHADE: Readonly<Record<string, number>> = { _L: 0, '': 1, _D: 2 };
const GRASS = 3;
const DIRT = 4;
const GRAVEL = 5;
const WATER = 13;

const surface = (code: number): GroundLook => ({ kind: 'surface', surface: code });

/**
 * What one of X-Plane's library polygons is drawn as, by its name; null for one that is not
 * ground to show. A name from a pack's own files gives null too: `ownLook` answers for those.
 */
export function libraryLook(name: string): GroundLook | null {
  const path = name.replace(/\\/g, '/');
  const asphalt = /^lib\/airport\/ground\/pavement\/asphalt(_L|_D[23]?)?\/(\w+)\.pol$/.exec(path);
  if (asphalt) {
    const shade = ASPHALT[ASPHALT_SHADE[asphalt[1] ?? ''] ?? 1];
    const look = asphalt[2] as keyof typeof shade;
    return surface(shade?.[look] ?? shade?.plain ?? 1);
  }
  const concrete = /^lib\/airport\/ground\/pavement\/concrete(_L|_D)?\/(\w+)\.pol$/.exec(path);
  if (concrete) {
    const shade = CONCRETE[CONCRETE_SHADE[concrete[1] ?? ''] ?? 1];
    const file = concrete[2] ?? '';
    const look = file.startsWith('new') ? 'new' : file.startsWith('dirty') ? 'dirty' : 'worn';
    return surface(shade?.[look] ?? 2);
  }
  // Tinted concrete and paving stones: concrete to a map.
  if (/^lib\/airport\/ground\/pavement\/(concrete_special|mosaic|tiles)\//.test(path)) {
    return surface(2);
  }
  // X-Plane 10's pavements, numbered by look with a light and a dark shade of each.
  const older = /^lib\/airport\/pavement\/(asphalt|concrete)_\d([DL])\.pol$/.exec(path);
  if (older) {
    const light = older[2] === 'L';
    if (older[1] === 'asphalt') return surface(light ? ASPHALT[1].plain : ASPHALT[3].plain);
    return surface(light ? CONCRETE[0].new : CONCRETE[1].new);
  }
  const terrain = /^lib\/airport\/ground\/(terrain|terrain_FX|water)\/(\w+)/.exec(path);
  if (terrain) {
    const what = terrain[2] ?? '';
    if (terrain[1] === 'water') return surface(WATER);
    if (what.startsWith('grass') || what.startsWith('lawn')) return surface(GRASS);
    if (what.startsWith('gravel')) return surface(GRAVEL);
    if (what.startsWith('sand') || what.startsWith('soil')) return surface(DIRT);
    return null;
  }
  const painted =
    /^lib\/airport\/(lines\/safety_area|markings\/colored_area)_(white|yellow|red|green|blue|black)\.pol$/.exec(
      path
    );
  if (painted) {
    return {
      kind: 'paint',
      paint: painted[2] as GroundPaint,
      hatched: painted[1] === 'lines/safety_area',
    };
  }
  return null;
}

/**
 * A draped polygon's outline and holes. Its corners are straight or curved exactly as an
 * apt.dat pavement's are (a curved corner carries the control point of the curve leaving it),
 * so they are read by the same code. Null for one with fewer than three corners.
 */
export function drapedOutline(
  polygon: Pick<DsfPolygonPlacement, 'param' | 'windings'>
): { coordinates: LonLatPath; holes?: LonLatPolygon } | null {
  const mapped = polygon.param === MAPPED_TO_PICTURE;
  const rows: string[] = [];
  for (const winding of polygon.windings) {
    if (winding.length < 3) continue;
    winding.forEach((corner, i) => {
      const last = i === winding.length - 1;
      const [longitude = 0, latitude = 0, controlLongitude, controlLatitude] = corner;
      // Mapped to a picture, the planes after the position are texture coordinates unless
      // there are eight of them.
      const curved =
        controlLongitude !== undefined &&
        controlLatitude !== undefined &&
        (mapped ? corner.length >= 8 : corner.length >= 4) &&
        (controlLongitude !== longitude || controlLatitude !== latitude);
      rows.push(
        curved
          ? `${last ? 114 : 112} ${latitude} ${longitude} ${controlLatitude} ${controlLongitude}`
          : `${last ? 113 : 111} ${latitude} ${longitude}`
      );
    });
  }
  const [outer, ...holes] = new PathParser(rows).getPaths('polygon');
  if (!outer || outer.coordinates.length < 3) return null;
  const kept = holes.map((hole) => hole.coordinates).filter((ring) => ring.length >= 3);
  return kept.length > 0
    ? { coordinates: outer.coordinates, holes: kept }
    : { coordinates: outer.coordinates };
}

/**
 * The ground one tile paints for an airport, in the tile's order (a later polygon lies over an
 * earlier one). `ofAirport` says whether a polygon is this airport's, from the airport the tile
 * files it under and where it lies; `ownLook` gives the look of a polygon that is not from
 * X-Plane's library, null to leave it out.
 */
export function groundFromPlacements(
  placements: DsfPlacements,
  ofAirport: (tagged: string | null, longitude: Degrees, latitude: Degrees) => boolean,
  ownLook: (name: string) => GroundLook | null = () => null
): DrapedGround[] {
  const looks = placements.polygonNames.map((name) => {
    if (!name.toLowerCase().endsWith('.pol')) return null;
    return name.replace(/\\/g, '/').startsWith('lib/') ? libraryLook(name) : ownLook(name);
  });
  const ground: DrapedGround[] = [];
  for (const polygon of placements.polygons) {
    const look = looks[polygon.definition];
    if (!look || polygon.param === MAPPED_TO_PICTURE) continue;
    const first = polygon.windings[0]?.[0];
    if (!first || !ofAirport(polygon.airport, first[0] ?? 0, first[1] ?? 0)) continue;
    const outline = drapedOutline(polygon);
    if (outline) ground.push({ ...outline, look });
  }
  return ground;
}
