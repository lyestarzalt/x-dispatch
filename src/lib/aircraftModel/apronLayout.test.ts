import { describe, expect, it } from 'vitest';
import {
  APRON_FENCES,
  APRON_GREENERY,
  APRON_PAINT,
  APRON_STANDING,
  CLEAR_LANE,
  LEAD_IN_END_Z,
  TAXIWAY,
  WEEDS_REACH,
  apronOutside,
  inClearLane,
} from './apronLayout';

describe('apron layout', () => {
  it('keeps the aircraft lane clear of everything that stands', () => {
    for (const placed of APRON_STANDING) {
      expect(inClearLane(placed.x, placed.z), placed.object).toBe(false);
    }
  });

  it('stands everything on the concrete', () => {
    for (const placed of APRON_STANDING) {
      expect(apronOutside(placed.x, placed.z), placed.object).toBeLessThan(0);
    }
  });

  it('paints no bay or restraint line in the lane: only the lead-in, road and taxiway cross it', () => {
    for (const line of APRON_PAINT) {
      if (line.kind !== 'roadEdge' && line.kind !== 'restraint') continue;
      const crossesRoad = line.points.every(([, z]) => z < CLEAR_LANE.to);
      if (crossesRoad) continue;
      for (const [x, z] of line.points) expect(inClearLane(x, z)).toBe(false);
    }
  });

  it('turns the lead-in line onto the taxiway centre line, tangent at both ends', () => {
    const curves = APRON_PAINT.filter((line) => line.kind === 'taxi' && line.points.length > 2);
    expect(curves).toHaveLength(2);
    for (const { points } of curves) {
      const [first, second] = points as [[number, number], [number, number]];
      const last = points[points.length - 1] as [number, number];
      const beforeLast = points[points.length - 2] as [number, number];
      expect(first[0]).toBeCloseTo(0, 6);
      expect(first[1]).toBeCloseTo(LEAD_IN_END_Z, 6);
      // Leaving the lead-in straight out (along -z), arriving along the taxiway (along x).
      expect(Math.abs(second[0] - first[0])).toBeLessThan(Math.abs(second[1] - first[1]));
      expect(last[1]).toBeCloseTo(TAXIWAY.z, 6);
      expect(Math.abs(last[1] - beforeLast[1])).toBeLessThan(Math.abs(last[0] - beforeLast[0]));
    }
  });

  it('uses no X-Plane 10 model', () => {
    const old = [
      'Cessna_172',
      'KingAirC90B',
      'Tow_Tractor_1',
      'GPU_1',
      'Belt_Loader',
      'Air_Start_1',
      'catering_truck_01',
    ];
    for (const placed of APRON_STANDING) {
      for (const name of old) expect(placed.object).not.toContain(name);
    }
  });

  it('grows trees on the grass, clear of the concrete by more than a crown', () => {
    const trees = APRON_GREENERY.filter((plant) => plant.kind !== 'weeds');
    expect(trees.length).toBeGreaterThan(50);
    for (const { x, z } of trees) expect(apronOutside(x, z)).toBeGreaterThan(6);
  });

  it('grows weeds only near the door, and none in the lane', () => {
    const weeds = APRON_GREENERY.filter((plant) => plant.kind === 'weeds');
    expect(weeds.length).toBeGreaterThan(20);
    for (const { x, z } of weeds) {
      expect(Math.hypot(x, z)).toBeLessThan(WEEDS_REACH);
      expect(inClearLane(x, z)).toBe(false);
    }
  });

  it('runs no fence across the lane or the hangar door', () => {
    for (const [from, to] of APRON_FENCES) {
      for (let t = 0; t <= 1; t += 0.01) {
        const x = from[0] + (to[0] - from[0]) * t;
        const z = from[1] + (to[1] - from[1]) * t;
        expect(inClearLane(x, z)).toBe(false);
        expect(Math.abs(x) < 44 && z > -1).toBe(false);
      }
    }
  });
});
