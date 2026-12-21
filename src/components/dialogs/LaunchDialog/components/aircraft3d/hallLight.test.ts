import { describe, expect, it } from 'vitest';
import { probeGrid, probeTexel, probesAlong } from './hallLight';

describe('probesAlong', () => {
  it('stands probes about nine metres apart, off the walls', () => {
    expect(probesAlong(60)).toBe(6);
    expect(probesAlong(30)).toBe(4);
  });

  it('never has fewer than two a side, however small the hall', () => {
    expect(probesAlong(8)).toBe(2);
    expect(probesAlong(2)).toBe(2);
  });
});

describe('probeGrid', () => {
  it('spreads the probes evenly between the walls, the floor and the roof', () => {
    const grid = probeGrid({ width: 30, height: 12, depth: 48 });
    expect(grid.count).toEqual([4, 2, 6]);
    expect(grid.first).toEqual([-13.5, 1.5, -22.5]);
    expect(grid.step).toEqual([9, 9, 9]);
    // The last probe is as far off its wall as the first.
    const last = grid.first.map((from, i) => from + (grid.count[i]! - 1) * grid.step[i]!);
    expect(last).toEqual([13.5, 10.5, 22.5]);
  });
});

describe('probeGrid over the ramp', () => {
  it('stands in a box set forward of the hall, with more probes along its length', () => {
    const grid = probeGrid({ width: 30, height: 12, depth: 120, middleZ: -40 }, 12);
    expect(grid.count[2]).toBe(12);
    expect(grid.first[2]).toBeCloseTo(-98.5, 6);
    const last = grid.first[2] + (grid.count[2] - 1) * grid.step[2];
    expect(last).toBeCloseTo(18.5, 6);
  });
});

describe('probeTexel', () => {
  it('keeps each direction in its own tile, and each level of z in its own row of tiles', () => {
    const count: [number, number, number] = [4, 2, 6];
    expect(probeTexel(count, [0, 0, 0], 0)).toEqual([0, 0]);
    expect(probeTexel(count, [3, 1, 0], 0)).toEqual([3, 1]);
    expect(probeTexel(count, [0, 0, 0], 5)).toEqual([20, 0]);
    expect(probeTexel(count, [2, 1, 5], 3)).toEqual([14, 11]);
  });

  it('gives every probe and direction a place of its own', () => {
    const count: [number, number, number] = [3, 2, 4];
    const places = new Set<string>();
    for (let face = 0; face < 6; face++)
      for (let z = 0; z < 4; z++)
        for (let y = 0; y < 2; y++)
          for (let x = 0; x < 3; x++) places.add(probeTexel(count, [x, y, z], face).join(','));
    expect(places.size).toBe(6 * 3 * 2 * 4);
  });
});
