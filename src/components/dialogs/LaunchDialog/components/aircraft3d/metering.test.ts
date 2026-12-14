import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { adapt, exposureFor, luminance, meanRadiance } from './metering';

const half = (values: number[]) => Uint16Array.from(values.map((v) => DataUtils.toHalfFloat(v)));

describe('metering', () => {
  it('averages half-float pixels, leaving alpha out', () => {
    const mean = meanRadiance(half([1, 0, 0, 1, 0, 0.5, 0, 1]));
    expect(mean[0]).toBeCloseTo(0.5, 3);
    expect(mean[1]).toBeCloseTo(0.25, 3);
    expect(mean[2]).toBe(0);
  });

  it('weighs green heaviest', () => {
    expect(luminance([0, 1, 0])).toBeGreaterThan(luminance([1, 0, 0]));
    expect(luminance([1, 1, 1])).toBeCloseTo(1, 6);
  });

  it('opens up for a dark scene and closes down for a bright one, within limits', () => {
    expect(exposureFor([0.17, 0.17, 0.17])).toBeCloseTo(1, 6);
    expect(exposureFor([0.08, 0.08, 0.08])).toBeGreaterThan(1);
    expect(exposureFor([0.4, 0.4, 0.4])).toBeLessThan(1);
    expect(exposureFor([0.0001, 0.0001, 0.0001])).toBe(1.8);
    expect(exposureFor([50, 50, 50])).toBe(0.6);
    expect(exposureFor([0, 0, 0])).toBe(1);
  });

  it('adapts gradually and then lands on the goal', () => {
    const first = adapt(1, 2, 0.1);
    expect(first).toBeGreaterThan(1);
    expect(first).toBeLessThan(2);
    expect(adapt(1.999, 2, 0.1)).toBe(2);
  });
});
