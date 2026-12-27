import { describe, expect, it } from 'vitest';
import { mirrorSize, splitIntoParts } from './floorMirror';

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

describe('splitIntoParts', () => {
  const solid = (count: number) => new Array<boolean>(count).fill(false);

  it('puts everything in one frame when the picture is drawn at once', () => {
    expect(splitIntoParts([5, 3, 1], solid(3), 1)).toEqual([0, 0, 0]);
  });

  it('gives every frame about the same to draw', () => {
    const weights = [900, 800, 700, 300, 200, 100, 50, 50];
    const parts = splitIntoParts(weights, solid(weights.length), 3);
    const load = [0, 0, 0];
    parts.forEach((part, index) => (load[part] = (load[part] ?? 0) + (weights[index] ?? 0)));
    expect(Math.max(...load) - Math.min(...load)).toBeLessThanOrEqual(100);
  });

  it('draws what is see-through in the last frame, over everything solid', () => {
    const parts = splitIntoParts([10, 1000, 10], [true, false, true], 3);
    expect(parts[0]).toBe(2);
    expect(parts[2]).toBe(2);
  });

  it('uses every frame it is given', () => {
    expect(new Set(splitIntoParts([3, 2, 1], solid(3), 3))).toEqual(new Set([0, 1, 2]));
  });
});
