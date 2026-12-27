/**
 * The ground a 3D object covers: the hull of its corners seen from above, in the object's own
 * metres (x east, z south, as OBJ8 has them), and that hull set down on the map at a position
 * and heading.
 */
import type { Obj8Model } from '@/lib/aircraftModel/obj8';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { METERS_PER_DEG_LAT } from '@/lib/utils/units/constants';
import type { LonLat } from '@/types/geo';
import type { Degrees, Meters, TrueDegrees } from '@/types/units';

/** Corners that move a building's outline by less than this are not kept. */
const HULL_TOLERANCE_M: Meters = 0.25;

/** A point seen from above: east and south of the object's origin, in metres. */
export type GroundPoint = [x: Meters, z: Meters];

export interface Footprint {
  /** Counter-clockwise seen from above, not closed. */
  hull: GroundPoint[];
  heightM: Meters;
}

/** The convex hull of points on the ground (Andrew's monotone chain). */
export function convexHull(points: GroundPoint[]): GroundPoint[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const cross = (o: GroundPoint, a: GroundPoint, b: GroundPoint) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (ordered: GroundPoint[]): GroundPoint[] => {
    const chain: GroundPoint[] = [];
    for (const point of ordered) {
      while (chain.length >= 2) {
        const last = chain[chain.length - 1];
        const before = chain[chain.length - 2];
        if (!last || !before || cross(before, last, point) > 0) break;
        chain.pop();
      }
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/**
 * A hull without the corners that do not turn it: a model's round pillar or curved roof edge
 * leaves dozens a few centimetres apart, and the map draws a block the same without them.
 * A corner goes when leaving it out moves the outline by less than `toleranceM`.
 */
export function simplifyHull(hull: GroundPoint[], toleranceM: Meters): GroundPoint[] {
  /** How far a point stands off the line through two others. */
  const offLine = (point: GroundPoint, from: GroundPoint, to: GroundPoint): number => {
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (span === 0) return Math.hypot(point[0] - from[0], point[1] - from[1]);
    return (
      Math.abs(
        (to[0] - from[0]) * (from[1] - point[1]) - (from[0] - point[0]) * (to[1] - from[1])
      ) / span
    );
  };
  const first = hull[0];
  if (!first || hull.length < 4) return hull;
  const kept: GroundPoint[] = [first];
  // The corners left out since the last one kept: the next line must stay close to them all,
  // or a slow curve would be straightened a little at every corner and end up flat.
  let skipped: GroundPoint[] = [];
  for (let i = 1; i < hull.length; i++) {
    const point = hull[i];
    const from = kept[kept.length - 1];
    const to = hull[(i + 1) % hull.length];
    if (!point || !from || !to) continue;
    if ([...skipped, point].every((left) => offLine(left, from, to) < toleranceM)) {
      skipped.push(point);
    } else {
      kept.push(point);
      skipped = [];
    }
  }
  return kept.length >= 3 ? kept : hull;
}

/** The area inside a ring of ground points, in square metres. */
export function ringArea(ring: GroundPoint[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a && b) twice += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(twice) / 2;
}

/**
 * What an object covers and how high it stands, from the parts that rise off the ground:
 * what it drapes on the ground (painted markings, a concrete pad) is not the building.
 * Null for an object with nothing standing.
 */
export function objectFootprint(model: Obj8Model): Footprint | null {
  const points: GroundPoint[] = [];
  let top = 0;
  for (const mesh of model.meshes) {
    if (mesh.draped) continue;
    const { positions } = mesh;
    for (let i = 0; i + 2 < positions.length; i += 3) {
      points.push([positions[i] ?? 0, positions[i + 2] ?? 0]);
      top = Math.max(top, positions[i + 1] ?? 0);
    }
  }
  if (points.length < 3) return null;
  return { hull: simplifyHull(convexHull(points), HULL_TOLERANCE_M), heightM: top };
}

/**
 * A ground point turned by a heading (clockwise from north, seen from above), as east and
 * north of the origin it was turned about.
 */
export function turned(point: GroundPoint, heading: Degrees): [east: Meters, north: Meters] {
  const angle = toRadians(heading);
  const [x, z] = point;
  // OBJ8's z runs south, so the object's own north is -z.
  return [x * Math.cos(angle) - z * Math.sin(angle), -x * Math.sin(angle) - z * Math.cos(angle)];
}

/** Several footprints placed about one origin, as the one footprint that covers them all. */
export function mergeFootprints(
  parts: { footprint: Footprint; x: Meters; z: Meters; raised: Meters; heading: Degrees }[]
): Footprint | null {
  const points: GroundPoint[] = [];
  let top = 0;
  for (const part of parts) {
    for (const point of part.footprint.hull) {
      const [east, north] = turned(point, part.heading);
      points.push([part.x + east, part.z - north]);
    }
    top = Math.max(top, part.raised + part.footprint.heightM);
  }
  if (points.length < 3) return null;
  return { hull: simplifyHull(convexHull(points), HULL_TOLERANCE_M), heightM: top };
}

function round7(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/** A hull set down at a position, facing a heading: its corners as longitude and latitude. */
export function placeHull(
  hull: GroundPoint[],
  longitude: Degrees,
  latitude: Degrees,
  heading: TrueDegrees
): LonLat[] {
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(toRadians(latitude));
  return hull.map((point) => {
    const [east, north] = turned(point, heading);
    // Seven decimals is a centimetre: more only makes the reply longer.
    return [
      round7(longitude + east / metersPerDegLon),
      round7(latitude + north / METERS_PER_DEG_LAT),
    ];
  });
}

/** A ring of positions as metres about its first corner, to measure it. */
export function ringInMetres(ring: LonLat[]): GroundPoint[] {
  const origin = ring[0];
  if (!origin) return [];
  const metersPerDegLon = METERS_PER_DEG_LAT * Math.cos(toRadians(origin[1]));
  return ring.map(([lon, lat]) => [
    (lon - origin[0]) * metersPerDegLon,
    -(lat - origin[1]) * METERS_PER_DEG_LAT,
  ]);
}
