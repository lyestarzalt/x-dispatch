import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { rangeOf } from './depthRange';

function picture(aheads: number[]): Uint16Array {
  const pixels = new Uint16Array(aheads.length * 4);
  aheads.forEach((ahead, i) => {
    pixels[i * 4] = DataUtils.toHalfFloat(ahead);
  });
  return pixels;
}

describe('rangeOf', () => {
  it('finds the nearest and the farthest surface', () => {
    const range = rangeOf(picture([12, 0.5, 40, 3]));
    expect(range.nearest).toBeCloseTo(0.5, 3);
    expect(range.farthest).toBeCloseTo(40, 3);
  });

  it('runs on for ever where no surface is drawn', () => {
    const range = rangeOf(picture([12, 0, 3]));
    expect(range.nearest).toBeCloseTo(3, 3);
    expect(range.farthest).toBe(Infinity);
  });
});
