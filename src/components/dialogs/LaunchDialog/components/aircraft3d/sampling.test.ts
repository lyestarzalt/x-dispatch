import { describe, expect, it } from 'vitest';
import { inUnitSquare, onDisc, withinPixel } from './sampling';

const SAMPLES = Array.from({ length: 64 }, (_, i) => i);

describe('sampling', () => {
  it('stays inside the unit square and covers its four quarters evenly', () => {
    const quarters = [0, 0, 0, 0];
    for (const i of SAMPLES) {
      const [u, v] = inUnitSquare(i);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      quarters[(u < 0.5 ? 0 : 1) + (v < 0.5 ? 0 : 2)]! += 1;
    }
    for (const count of quarters) expect(Math.abs(count - 16)).toBeLessThanOrEqual(3);
  });

  it('centres pixel offsets on the pixel', () => {
    const mean = SAMPLES.reduce((sum, i) => sum + withinPixel(i)[0], 0) / SAMPLES.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    for (const i of SAMPLES) expect(Math.abs(withinPixel(i)[1])).toBeLessThanOrEqual(0.5);
  });

  it('keeps disc points within the radius', () => {
    for (const i of SAMPLES) expect(Math.hypot(...onDisc(i, 0.4))).toBeLessThanOrEqual(0.4);
  });
});
