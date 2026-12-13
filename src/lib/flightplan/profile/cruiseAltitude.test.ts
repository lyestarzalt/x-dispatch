import { describe, expect, it } from 'vitest';
import type { EnrichedFlightPlan } from '@/types/fms';
import { cruiseAltitudeFor } from './cruiseAltitude';

const plan = (altitudes: number[], stepClimbs?: EnrichedFlightPlan['stepClimbs']) =>
  ({
    waypoints: altitudes.map((altitude, i) => ({
      id: `W${i}`,
      via: i === 0 ? 'ADEP' : i === altitudes.length - 1 ? 'ADES' : 'DRCT',
      altitude,
    })),
    stepClimbs,
  }) as unknown as EnrichedFlightPlan;

describe('cruiseAltitudeFor', () => {
  it('is the stored level when there is one', () => {
    expect(cruiseAltitudeFor(plan([0, 30000, 0]), 34000)).toBe(34000);
  });

  it('is the highest enroute altitude without a stored level', () => {
    expect(cruiseAltitudeFor(plan([40000, 28000, 30000, 0]), null)).toBe(30000);
    expect(cruiseAltitudeFor(plan([0, 0, 0]), null)).toBeNull();
  });

  it('is the level before the first step, not the highest step', () => {
    const stepped = plan(
      [0, 29000, 29000, 33000, 37000, 0],
      [
        { waypointIndex: 2, altitudeFt: 33000 },
        { waypointIndex: 3, altitudeFt: 37000 },
      ]
    );
    expect(cruiseAltitudeFor(stepped, null)).toBe(29000);
  });
});
