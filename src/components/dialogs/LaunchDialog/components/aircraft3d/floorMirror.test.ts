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

  it('draws it at a quarter of the view while the camera moves', () => {
    expect(mirrorSize(1600, 900, true)).toEqual({ width: 400, height: 225 });
  });

  it('never draws more while moving than at rest', () => {
    for (const [w, h] of [
      [1600, 900],
      [3840, 2400],
      [1, 1],
    ] as const) {
      const rest = mirrorSize(w, h);
      const moving = mirrorSize(w, h, true);
      expect(moving.width * moving.height).toBeLessThanOrEqual(rest.width * rest.height);
    }
  });
});
