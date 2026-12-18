import { describe, expect, it } from 'vitest';
import { mirrorSize } from './floorMirror';

describe('mirrorSize', () => {
  it('draws the mirror at half the view, keeping its shape', () => {
    expect(mirrorSize(1600, 900)).toEqual({ width: 800, height: 450 });
  });

  it('never draws more pixels than the square picture it replaced', () => {
    const { width, height } = mirrorSize(3840, 2400);
    expect(width * height).toBeLessThanOrEqual(1024 * 1024 + 4096);
    expect(width / height).toBeCloseTo(3840 / 2400, 2);
  });
});
