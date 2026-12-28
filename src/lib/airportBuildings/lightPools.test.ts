import { describe, expect, it } from 'vitest';
import { lightPool } from './lightPools';

describe('lightPool', () => {
  it('lays the pool under a lamp that points straight down, as wide as its beam', () => {
    // 20 m up, a beam 45 degrees to each side: 20 m of ground each way.
    const pool = lightPool(20, [0, -1, 0], Math.cos(Math.PI / 4));
    expect(pool?.east).toBeCloseTo(0);
    expect(pool?.south).toBeCloseTo(0);
    expect(pool?.radius).toBeCloseTo(20);
  });

  it('throws the pool the way a leaning lamp points', () => {
    // X-Plane's apron light: 34.35 m up, leaning east and north, a beam 15 degrees to each side.
    const pool = lightPool(34.35, [0.35355341, -0.86602545, -0.35355341], 0.96592583);
    expect(pool?.east).toBeCloseTo(14.02, 1);
    expect(pool?.south).toBeCloseTo(-14.02, 1);
    expect(pool?.radius).toBeCloseTo(10.63, 1);
  });

  it('gives a lamp that shines all round a pool twice its height across', () => {
    expect(lightPool(8, [0, -1, 0], 0)).toEqual({ east: 0, south: 0, radius: 16 });
  });

  it('gives none to a lamp at ground level or one aimed level', () => {
    expect(lightPool(0.5, [0, -1, 0], 0.7)).toBeNull();
    expect(lightPool(20, [1, 0, 0], 0.7)).toBeNull();
  });

  it('keeps a nearly level beam near its mast and its pool to a size', () => {
    const pool = lightPool(10, [0.9539, -0.3, 0], 0.5);
    expect(Math.hypot(pool?.east ?? 0, pool?.south ?? 0)).toBeCloseTo(30);
    expect(pool?.radius).toBeCloseTo(57.7, 1);
  });
});
