import { describe, expect, it } from 'vitest';
import type { HangarLight } from '@/types/aircraftModel';
import { pairLamps } from './hangarLamps';

function lamp(x: number, y: number, z: number): HangarLight {
  return {
    position: [x, y, z],
    direction: [0, -1, 0],
    color: [1, 0.9, 0.8],
    intensity: 12500,
    coneCos: 0.42,
  };
}

describe('pairLamps', () => {
  // Laminar's 88 m hangar: three rows of four ceiling lamps, 16.7 m apart along the hall.
  const HALL = [-21, 0, 21].flatMap((x) =>
    [-16.6, -33.3, -50, -66.7].map((z) => lamp(x, x === 0 ? 23.2 : 18.4, z))
  );

  it('joins the lamps of each row two by two, keeping all their light', () => {
    const paired = pairLamps(HALL);
    expect(paired).toHaveLength(6);
    expect(paired.reduce((sum, l) => sum + l.intensity, 0)).toBe(12 * 12500);
    expect(paired.every((l) => l.lamps.length === 2)).toBe(true);
    const middle = paired.filter((l) => l.position[0] === 0);
    expect(middle.map((l) => l.position[1])).toEqual([23.2, 23.2]);
    expect(middle[0]?.position[2]).toBeCloseTo(-58.35, 6);
    expect(middle[1]?.position[2]).toBeCloseTo(-24.95, 6);
  });

  it('leaves the last lamp of an odd row on its own', () => {
    const paired = pairLamps(HALL.slice(0, 3));
    expect(paired.map((l) => l.intensity)).toEqual([25000, 12500]);
  });
});
