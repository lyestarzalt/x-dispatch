/**
 * The signs and letters an airport's scenery tile paints on the ground: each is a small
 * polygon that shows one piece of a sheet of characters (X-Plane's `DrapedLocSigns`,
 * `DrapedDirSigns`, `DrapedRwySigns` and `draped_letters_*`), with the piece given corner by
 * corner as texture coordinates.
 */
import type { DsfPlacements } from '@/lib/parsers/dsf/placements';
import type { Degrees } from '@/types/units';

/** A draped polygon with this parameter carries its own texture coordinates at every corner. */
const MAPPED_TO_PICTURE = 65535;

/** Every piece cut from one sheet, as triangles. */
export interface GroundSignMesh {
  /** The sheet's library name (`lib/airport/markings/DrapedLocSigns.pol`). */
  sheet: string;
  /** Longitude and latitude of each corner, two numbers a corner. */
  corners: Float64Array;
  /** The sheet's s and t at each corner, t measured up from the bottom of the picture. */
  uvs: Float32Array;
  indices: Uint32Array;
}

/** Whether a library polygon is one of X-Plane's sheets of painted signs or letters. */
export function isSignSheet(name: string): boolean {
  return /^lib\/airport\/(signs|markings)\/(Draped\w+Signs|draped_letters_\w+)\.pol$/.test(
    name.replace(/\\/g, '/')
  );
}

/** The painted signs one tile lays for an airport, one mesh a sheet. */
export function signsFromPlacements(
  placements: DsfPlacements,
  ofAirport: (tagged: string | null, longitude: Degrees, latitude: Degrees) => boolean
): GroundSignMesh[] {
  const bySheet = new Map<number, { corners: number[]; uvs: number[]; indices: number[] }>();
  placements.polygons.forEach((polygon) => {
    if (polygon.param !== MAPPED_TO_PICTURE) return;
    if (!isSignSheet(placements.polygonNames[polygon.definition] ?? '')) return;
    const winding = polygon.windings[0] ?? [];
    const first = winding[0];
    // Four planes a corner: where it is and which point of the sheet shows there.
    if (winding.length < 3 || !first || first.length !== 4) return;
    if (!ofAirport(polygon.airport, first[0] ?? 0, first[1] ?? 0)) return;
    let mesh = bySheet.get(polygon.definition);
    if (!mesh) {
      mesh = { corners: [], uvs: [], indices: [] };
      bySheet.set(polygon.definition, mesh);
    }
    const base = mesh.corners.length / 2;
    for (const [longitude = 0, latitude = 0, s = 0, t = 0] of winding) {
      mesh.corners.push(longitude, latitude);
      mesh.uvs.push(s, t);
    }
    // A piece is a small convex shape: a fan from its first corner covers it.
    for (let i = 1; i + 1 < winding.length; i++) mesh.indices.push(base, base + i, base + i + 1);
  });
  return [...bySheet].map(([definition, mesh]) => ({
    sheet: placements.polygonNames[definition] ?? '',
    corners: Float64Array.from(mesh.corners),
    uvs: Float32Array.from(mesh.uvs),
    indices: Uint32Array.from(mesh.indices),
  }));
}
