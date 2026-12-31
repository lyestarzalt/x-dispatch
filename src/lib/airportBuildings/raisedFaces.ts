/**
 * An object often lays one surface a hair in front of another: an advertisement on a jet
 * bridge's wall, a sign on a door, a painted panel. X-Plane tells the two apart at any
 * distance; the map's depth is coarser (some 3 mm at 700 m, 3 cm at 2 km), so from afar the two
 * land on one depth and flicker. This finds the triangles that lie just in front of another,
 * for the map to draw them pulled towards the camera.
 */
import type { Meters } from '@/types/units';

/** A surface this close in front of another is on it, not a part of its own. */
export const RAISED_WITHIN_M: Meters = 0.05;
/** Nearer than this the two are one surface written twice, and neither is in front. */
const SAME_SURFACE_M: Meters = 0.0002;
/** Two triangles face the same way when their normals agree this well (about 2.5 degrees). */
const SAME_FACING = 0.999;
/**
 * The grid the triangles are looked up by is as fine as the object is dense: a cell holds a few
 * triangles whether the object is a terminal or a fuel truck. These are its bounds.
 */
const SMALLEST_CELL_M: Meters = 0.1;
const LARGEST_CELL_M: Meters = 2;
/** A triangle over more cells than this is kept in a list of its own, tried against every other. */
const MOST_CELLS = 512;

interface Face {
  /** Its first corner's place in the positions it came from. */
  a: [number, number, number];
  ab: [number, number, number];
  ac: [number, number, number];
  normal: [number, number, number];
  /** What barycentric coordinates are worked out from. */
  d00: number;
  d01: number;
  d11: number;
  scale: number;
}

function faceAt(positions: Float32Array, at: number): Face | null {
  const p = (i: number): number => positions[at + i] ?? 0;
  const a: [number, number, number] = [p(0), p(1), p(2)];
  const ab: [number, number, number] = [p(3) - a[0], p(4) - a[1], p(5) - a[2]];
  const ac: [number, number, number] = [p(6) - a[0], p(7) - a[1], p(8) - a[2]];
  const nx = ab[1] * ac[2] - ab[2] * ac[1];
  const ny = ab[2] * ac[0] - ab[0] * ac[2];
  const nz = ab[0] * ac[1] - ab[1] * ac[0];
  const length = Math.hypot(nx, ny, nz);
  // A triangle with its corners in one line covers nothing.
  if (!(length > 1e-9)) return null;
  const d00 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const d01 = ab[0] * ac[0] + ab[1] * ac[1] + ab[2] * ac[2];
  const d11 = ac[0] * ac[0] + ac[1] * ac[1] + ac[2] * ac[2];
  return {
    a,
    ab,
    ac,
    normal: [nx / length, ny / length, nz / length],
    d00,
    d01,
    d11,
    scale: 1 / (d00 * d11 - d01 * d01),
  };
}

/** How far `point` is in front of `face`, if it is over it and within reach; else null. */
function inFrontOf(point: readonly [number, number, number], face: Face): Meters | null {
  const x = point[0] - face.a[0];
  const y = point[1] - face.a[1];
  const z = point[2] - face.a[2];
  const gap = x * face.normal[0] + y * face.normal[1] + z * face.normal[2];
  if (!(gap > SAME_SURFACE_M) || gap > RAISED_WITHIN_M) return null;
  const d20 = x * face.ab[0] + y * face.ab[1] + z * face.ab[2];
  const d21 = x * face.ac[0] + y * face.ac[1] + z * face.ac[2];
  const v = (face.d11 * d20 - face.d01 * d21) * face.scale;
  const w = (face.d00 * d21 - face.d01 * d20) * face.scale;
  return v >= 0 && w >= 0 && v + w <= 1 ? gap : null;
}

/**
 * Which triangles of an object lie just in front of another that faces the same way. `meshes`
 * are the object's surfaces as plain triangles, nine numbers each, all in one frame; the
 * answer has one flag a triangle for each, 1 for a raised one.
 */
export function raisedFaces(meshes: readonly Float32Array[]): Uint8Array[] {
  const faces: (Face | null)[][] = meshes.map((positions) => {
    const list: (Face | null)[] = [];
    for (let at = 0; at + 8 < positions.length; at += 9) list.push(faceAt(positions, at));
    return list;
  });
  // What the object spans, each triangle with the reach of the test round it.
  const low: [number, number, number] = [Infinity, Infinity, Infinity];
  const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  /** The longest side of every triangle's box, added up. */
  let sizes = 0;
  const span = (face: Face, k: 0 | 1 | 2): [number, number] => [
    Math.min(0, face.ab[k], face.ac[k]) + face.a[k] - RAISED_WITHIN_M,
    Math.max(0, face.ab[k], face.ac[k]) + face.a[k] + RAISED_WITHIN_M,
  ];
  const AXES = [0, 1, 2] as const;
  for (const list of faces) {
    for (const face of list) {
      if (!face) continue;
      count++;
      let longest = 0;
      for (const k of AXES) {
        const [from, to] = span(face, k);
        low[k] = Math.min(low[k], from);
        high[k] = Math.max(high[k], to);
        longest = Math.max(longest, to - from);
      }
      sizes += longest;
    }
  }
  if (count === 0) return faces.map((list) => new Uint8Array(list.length));
  // A cell about the size of a triangle, or of a triangle's share of the object when it is
  // packed tighter than that: a terminal's triangles lie on its walls, a truck's fill it.
  const volume = (high[0] - low[0]) * (high[1] - low[1]) * (high[2] - low[2]);
  const cellM = Math.min(
    LARGEST_CELL_M,
    Math.max(SMALLEST_CELL_M, Math.min(2 * Math.cbrt(volume / count), sizes / count))
  );
  const cellOf = (value: Meters, k: 0 | 1 | 2): number => Math.floor((value - low[k]) / cellM);
  const rows = cellOf(high[1], 1) + 1;
  const columns = cellOf(high[2], 2) + 1;
  const keyOf = (x: number, y: number, z: number): number => (x * rows + y) * columns + z;

  const cells = new Map<number, Face[]>();
  const large: Face[] = [];
  for (const list of faces) {
    for (const face of list) {
      if (!face) continue;
      const [x0, x1] = span(face, 0).map((value) => cellOf(value, 0)) as [number, number];
      const [y0, y1] = span(face, 1).map((value) => cellOf(value, 1)) as [number, number];
      const [z0, z1] = span(face, 2).map((value) => cellOf(value, 2)) as [number, number];
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > MOST_CELLS) {
        large.push(face);
        continue;
      }
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          for (let z = z0; z <= z1; z++) {
            const key = keyOf(x, y, z);
            const held = cells.get(key);
            if (held) held.push(face);
            else cells.set(key, [face]);
          }
        }
      }
    }
  }
  const isRaised = (face: Face): boolean => {
    const middle: [number, number, number] = [
      face.a[0] + (face.ab[0] + face.ac[0]) / 3,
      face.a[1] + (face.ab[1] + face.ac[1]) / 3,
      face.a[2] + (face.ab[2] + face.ac[2]) / 3,
    ];
    const over = (other: Face): boolean =>
      other !== face &&
      face.normal[0] * other.normal[0] +
        face.normal[1] * other.normal[1] +
        face.normal[2] * other.normal[2] >
        SAME_FACING &&
      inFrontOf(middle, other) !== null;
    const near = cells.get(keyOf(cellOf(middle[0], 0), cellOf(middle[1], 1), cellOf(middle[2], 2)));
    return (near?.some(over) ?? false) || large.some(over);
  };
  return faces.map((list) => Uint8Array.from(list, (face) => (face && isRaised(face) ? 1 : 0)));
}
