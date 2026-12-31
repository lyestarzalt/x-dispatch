/**
 * The ground under an airport's scene as a grid of heights. X-Plane flattens the ground an
 * airport stands on; the map's terrain does not, so a scene built on a level plane floats over
 * the low places and is buried in the high ones. The map layer lifts every point of the scene
 * by the height read here, and the scene then follows the ground the map draws.
 */
import type { Meters } from '@/types/units';

/** The finest the grid gets: finer than the terrain's own elevation samples anywhere. */
const FINEST_CELL_M: Meters = 15;
/** The most points along a side, which bounds the work of reading the terrain again. */
const MOST_POINTS = 160;
/** The grid reaches this far past the scene's outermost point. */
const MARGIN_M: Meters = 60;

/** A grid over the scene's metres (x east, z south), `columns` by `rows` points. */
export interface GroundGrid {
  /** The first point's place. */
  x0: Meters;
  z0: Meters;
  /** The distance between two points along x and along z. */
  cellM: Meters;
  /** Points along x and along z, each at least 2. */
  columns: number;
  rows: number;
}

/** The scene's extent on the ground. */
export interface GroundExtent {
  minX: Meters;
  maxX: Meters;
  minZ: Meters;
  maxZ: Meters;
}

/** Widens an extent to hold the points of `values`, read `stride` numbers a point, x then y then z. */
export function extendExtent(
  extent: GroundExtent | null,
  values: ArrayLike<number>,
  stride: number
): GroundExtent | null {
  let out = extent;
  for (let i = 0; i + 2 < values.length; i += stride) {
    const x = values[i] ?? 0;
    const z = values[i + 2] ?? 0;
    if (!out) out = { minX: x, maxX: x, minZ: z, maxZ: z };
    else {
      if (x < out.minX) out.minX = x;
      if (x > out.maxX) out.maxX = x;
      if (z < out.minZ) out.minZ = z;
      if (z > out.maxZ) out.maxZ = z;
    }
  }
  return out;
}

/** The grid that covers an extent: as fine as allowed, coarser for an airport too large for that. */
export function planGroundGrid(extent: GroundExtent | null): GroundGrid {
  const box = extent ?? { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  const x0 = box.minX - MARGIN_M;
  const z0 = box.minZ - MARGIN_M;
  const width = box.maxX - box.minX + 2 * MARGIN_M;
  const depth = box.maxZ - box.minZ + 2 * MARGIN_M;
  const cellM = Math.max(FINEST_CELL_M, Math.max(width, depth) / (MOST_POINTS - 1));
  return {
    x0,
    z0,
    cellM,
    columns: Math.max(2, Math.ceil(width / cellM) + 1),
    rows: Math.max(2, Math.ceil(depth / cellM) + 1),
  };
}

/**
 * Reads the ground at every point of the grid, row by row from `z0`, as the height above
 * `baseM`. Returns whether any value differs from what `into` held.
 */
export function readGround(
  grid: GroundGrid,
  heightAt: (x: Meters, z: Meters) => Meters,
  baseM: Meters,
  into: Float32Array
): boolean {
  let changed = false;
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      const at = row * grid.columns + column;
      const value = Math.fround(
        heightAt(grid.x0 + column * grid.cellM, grid.z0 + row * grid.cellM) - baseM
      );
      if (into[at] !== value) {
        into[at] = value;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * The ground at a place, between the grid's points; the edge's value past the edge. The map
 * layer's shader does the same sum, so this is what a point of the scene is lifted by.
 */
export function groundAt(
  grid: GroundGrid,
  heights: ArrayLike<number>,
  x: Meters,
  z: Meters
): Meters {
  const across = Math.min(Math.max((x - grid.x0) / grid.cellM, 0), grid.columns - 1);
  const down = Math.min(Math.max((z - grid.z0) / grid.cellM, 0), grid.rows - 1);
  const column = Math.min(Math.floor(across), grid.columns - 2);
  const row = Math.min(Math.floor(down), grid.rows - 2);
  const fx = across - column;
  const fz = down - row;
  const value = (r: number, c: number): number => heights[r * grid.columns + c] ?? 0;
  const near = value(row, column) * (1 - fx) + value(row, column + 1) * fx;
  const far = value(row + 1, column) * (1 - fx) + value(row + 1, column + 1) * fx;
  return near * (1 - fz) + far * fz;
}
