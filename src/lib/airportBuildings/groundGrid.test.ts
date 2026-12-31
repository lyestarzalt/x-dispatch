import { describe, expect, it } from 'vitest';
import { extendExtent, groundAt, planGroundGrid, readGround } from './groundGrid';

describe('extendExtent', () => {
  it('holds every point, whatever lies between x and z', () => {
    const walls = extendExtent(null, [10, 5, -20, -30, 9, 40], 3);
    expect(walls).toEqual({ minX: -30, maxX: 10, minZ: -20, maxZ: 40 });
    // An object's places carry a heading after x, y, z.
    expect(extendExtent(walls, [200, 0, 0, 90], 4)).toEqual({
      minX: -30,
      maxX: 200,
      minZ: -20,
      maxZ: 40,
    });
  });

  it('stays empty without points', () => {
    expect(extendExtent(null, [], 3)).toBeNull();
  });
});

describe('planGroundGrid', () => {
  it('covers the scene and a margin at the finest spacing for a small airport', () => {
    const grid = planGroundGrid({ minX: -300, maxX: 300, minZ: -100, maxZ: 100 });
    expect(grid.cellM).toBe(15);
    expect(grid.x0).toBeLessThan(-300);
    expect(grid.z0).toBeLessThan(-100);
    expect(grid.x0 + (grid.columns - 1) * grid.cellM).toBeGreaterThan(300);
    expect(grid.z0 + (grid.rows - 1) * grid.cellM).toBeGreaterThan(100);
  });

  it('spaces the points wider for a large airport, never more than 160 a side', () => {
    const grid = planGroundGrid({ minX: -4000, maxX: 4000, minZ: -2500, maxZ: 2500 });
    expect(grid.cellM).toBeGreaterThan(15);
    expect(grid.columns).toBeLessThanOrEqual(160);
    expect(grid.rows).toBeLessThanOrEqual(160);
    expect(grid.x0 + (grid.columns - 1) * grid.cellM).toBeGreaterThanOrEqual(4000);
  });

  it('gives a grid with something between its points for an empty scene', () => {
    const grid = planGroundGrid(null);
    expect(grid.columns).toBeGreaterThanOrEqual(2);
    expect(grid.rows).toBeGreaterThanOrEqual(2);
  });
});

describe('readGround and groundAt', () => {
  const grid = planGroundGrid({ minX: -300, maxX: 300, minZ: -100, maxZ: 100 });
  /** A hillside: 8 m up for every 100 m east, 3 m down for every 100 m south, 714 m at the origin. */
  const slope = (x: number, z: number): number => 714 + 0.08 * x - 0.03 * z;

  it('puts a point of the scene on the sloping ground wherever it stands', () => {
    const heights = new Float32Array(grid.columns * grid.rows);
    readGround(grid, slope, slope(0, 0), heights);
    for (const [x, z] of [
      [0, 0],
      [287.5, -93],
      [-212, 71.3],
      [3, 99],
    ] as const) {
      expect(groundAt(grid, heights, x, z)).toBeCloseTo(slope(x, z) - 714, 3);
    }
  });

  it('is level where the ground is level', () => {
    const heights = new Float32Array(grid.columns * grid.rows);
    readGround(grid, () => 20, 20, heights);
    expect(groundAt(grid, heights, 120, -40)).toBe(0);
  });

  it('holds the edge value past the edge', () => {
    const heights = new Float32Array(grid.columns * grid.rows);
    readGround(grid, slope, 714, heights);
    const edgeX = grid.x0 + (grid.columns - 1) * grid.cellM;
    expect(groundAt(grid, heights, edgeX + 500, 0)).toBeCloseTo(slope(edgeX, 0) - 714, 3);
  });

  it('says whether the ground changed since it was last read', () => {
    const heights = new Float32Array(grid.columns * grid.rows);
    expect(readGround(grid, slope, 714, heights)).toBe(true);
    expect(readGround(grid, slope, 714, heights)).toBe(false);
    expect(readGround(grid, (x, z) => slope(x, z) + 1, 714, heights)).toBe(true);
  });
});
