import { describe, expect, it } from 'vitest';
import { raisedFaces } from './raisedFaces';

/** A square in the plane z = `z`, facing +z, as two triangles. */
function panel(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z];
}

describe('raisedFaces', () => {
  it('marks an advertisement a centimetre in front of the wall it is on, and not the wall', () => {
    const wall = Float32Array.from(panel(0, 0, 10, 4, 0));
    const advert = Float32Array.from(panel(2, 1, 5, 3, 0.01));
    expect(raisedFaces([wall, advert]).map((flags) => [...flags])).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('finds it within one surface too', () => {
    const both = Float32Array.from([...panel(0, 0, 10, 4, 0), ...panel(2, 1, 5, 3, 0.02)]);
    expect([...(raisedFaces([both])[0] ?? [])]).toEqual([0, 0, 1, 1]);
  });

  it('leaves alone what stands clear of the wall, beside it, or faces the other way', () => {
    const wall = Float32Array.from(panel(0, 0, 10, 4, 0));
    const awning = Float32Array.from(panel(2, 1, 5, 3, 0.5));
    const beside = Float32Array.from(panel(20, 1, 25, 3, 0.01));
    // The back of a thin board: the same place, turned round.
    const back = Float32Array.from(panel(2, 1, 5, 3, 0.01)).map((value, i, all) =>
      i % 9 >= 3 && i % 9 < 6 ? (all[i + 3] ?? 0) : i % 9 >= 6 ? (all[i - 3] ?? 0) : value
    );
    expect(raisedFaces([wall, awning, beside, back]).flatMap((flags) => [...flags])).toEqual(
      new Array<number>(8).fill(0)
    );
  });

  it('does not take one surface written twice for a raised one', () => {
    const wall = Float32Array.from(panel(0, 0, 10, 4, 0));
    expect(raisedFaces([wall, wall.slice()]).flatMap((flags) => [...flags])).toEqual([0, 0, 0, 0]);
  });

  it('looks a small sign up against a wall far larger than the grid', () => {
    const wall = Float32Array.from(panel(-400, -50, 400, 50, 0));
    const sign = Float32Array.from(panel(300, 20, 301, 21, 0.03));
    expect([...(raisedFaces([wall, sign])[1] ?? [])]).toEqual([1, 1]);
  });

  it('gives no flag to a triangle with no area', () => {
    expect([...(raisedFaces([Float32Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0])])[0] ?? [])]).toEqual([
      0,
    ]);
  });
});
