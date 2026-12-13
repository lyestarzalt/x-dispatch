import { describe, expect, it } from 'vitest';
import type { FMSFlightPlan, RunwayEnd } from '@/types/fms';
import {
  CUSTOM_FINAL_DEFAULT,
  CUSTOM_FINAL_NAME,
  clampCustomFinal,
  customApproach,
  customFinalCourse,
  customFinalFixId,
  customFinalSlope,
} from './customApproach';
import { serializeFms } from './fmsWriter';
import { bearingDeg, greatCircleNm } from './geometry';
import { builtProcedurePaths } from './legGeometry';
import {
  composePlan,
  matchProcedure,
  planForFile,
  planForRoute,
  suggestProcedures,
} from './procedures';

// London Heathrow 27L, from apt.dat: threshold 51.4649640 -0.4340318, far end (09R)
// 51.4647882 -0.4867169, airport elevation 83 ft.
const THRESHOLD = { latitude: 51.464964, longitude: -0.4340318 };
const FAR_END = { latitude: 51.4647882, longitude: -0.4867169 };
const EGLL_27L: RunwayEnd = {
  name: '27L',
  ...THRESHOLD,
  headingDeg: bearingDeg(THRESHOLD, FAR_END),
  lengthNm: greatCircleNm(THRESHOLD, FAR_END),
  elevationFt: 83,
};

describe('customApproach', () => {
  it('starts on the extended centreline and ends on the threshold', () => {
    const approach = customApproach(EGLL_27L, CUSTOM_FINAL_DEFAULT);
    expect(approach).toMatchObject({
      type: 'APPROACH',
      name: CUSTOM_FINAL_NAME,
      runway: 'RW27L',
      transition: null,
      custom: true,
    });
    const [start, runway] = approach.waypoints;
    expect(approach.waypoints).toHaveLength(2);
    expect(start).toMatchObject({ fixId: 'RW27L+3', pathTerminator: 'IF', resolved: true });
    expect(runway).toMatchObject({
      fixId: 'RW27L',
      fixType: 'E',
      pathTerminator: 'TF',
      ...THRESHOLD,
    });

    const fix = { latitude: start!.latitude!, longitude: start!.longitude! };
    // East of the threshold, three miles out, lined up with the runway.
    expect(fix.longitude).toBeGreaterThan(THRESHOLD.longitude);
    expect(greatCircleNm(fix, THRESHOLD)).toBeCloseTo(3, 3);
    // The course on arrival at the threshold is the runway heading.
    expect(bearingDeg(THRESHOLD, fix)).toBeCloseTo((EGLL_27L.headingDeg + 180) % 360, 6);
  });

  it('crosses the start at the height above the rounded elevation, the threshold at the elevation', () => {
    const [start, runway] = customApproach(EGLL_27L, CUSTOM_FINAL_DEFAULT).waypoints;
    expect(start!.altitude).toEqual({ descriptor: '@', altitude1: 1080, altitude2: null });
    expect(runway!.altitude).toEqual({ descriptor: '@', altitude1: 83, altitude2: null });
  });

  it('carries no altitude when the airport elevation is unknown', () => {
    const [start, runway] = customApproach(
      { ...EGLL_27L, elevationFt: undefined },
      CUSTOM_FINAL_DEFAULT
    ).waypoints;
    expect(start!.altitude).toBeNull();
    expect(runway!.altitude).toBeNull();
  });

  it('turns the final by the offset, positive to the right of the runway heading', () => {
    const final = { distanceNm: 5, heightFt: 1500, offsetDeg: 30 };
    expect(customFinalCourse(EGLL_27L, final)).toBeCloseTo(EGLL_27L.headingDeg + 30, 6);
    const [start] = customApproach(EGLL_27L, final).waypoints;
    const fix = { latitude: start!.latitude!, longitude: start!.longitude! };
    expect(greatCircleNm(fix, THRESHOLD)).toBeCloseTo(5, 3);
    // Flying about 300 degrees to a runway that points 270: the fix lies to the south-east.
    expect(fix.latitude).toBeLessThan(THRESHOLD.latitude);
    expect(bearingDeg(THRESHOLD, fix)).toBeCloseTo((EGLL_27L.headingDeg + 30 + 180) % 360, 6);
    expect(start!.fixId).toBe('RW27L+5');
  });

  it('wraps a final course past north', () => {
    expect(
      customFinalCourse(
        { ...EGLL_27L, headingDeg: 350 },
        { ...CUSTOM_FINAL_DEFAULT, offsetDeg: 20 }
      )
    ).toBeCloseTo(10, 6);
  });

  it('keeps the figures inside their limits', () => {
    expect(clampCustomFinal({ distanceNm: 40, heightFt: 20, offsetDeg: -120 })).toEqual({
      distanceNm: 20,
      heightFt: 100,
      offsetDeg: -90,
    });
    const [start] = customApproach(EGLL_27L, {
      distanceNm: 40,
      heightFt: 1000,
      offsetDeg: 0,
    }).waypoints;
    expect(start!.fixId).toBe('RW27L+20');
  });

  it('gives the slope of the default final as three degrees', () => {
    // 1000 ft over 3 NM.
    expect(customFinalSlope(CUSTOM_FINAL_DEFAULT)).toBeCloseTo(3.14, 2);
    expect(customFinalFixId('09R', 2.5)).toBe('RW09R+3');
  });

  it('is drawn by the procedure code as one straight line from the fix to the threshold', () => {
    const approach = customApproach(EGLL_27L, CUSTOM_FINAL_DEFAULT);
    const [path] = builtProcedurePaths({ approach });
    expect(path).toBeDefined();
    expect(path!.kind).toBe('approach');
    expect(path!.via).toBe(CUSTOM_FINAL_NAME);
    const first = path!.path[0]!;
    const last = path!.path[path!.path.length - 1]!;
    expect(first.latitude).toBeCloseTo(approach.waypoints[0]!.latitude!, 6);
    expect(last.latitude).toBeCloseTo(THRESHOLD.latitude, 6);
    expect(last.longitude).toBeCloseTo(THRESHOLD.longitude, 6);
    // Straight: every drawn point stays on the course to the threshold.
    for (const point of path!.path.slice(0, -1)) {
      expect(bearingDeg(point, THRESHOLD)).toBeCloseTo(EGLL_27L.headingDeg, 0);
    }
    expect(path!.missedPath ?? []).toHaveLength(0);
  });
});

// Amsterdam to Heathrow by the Lambourne VOR (51.6461 0.1517).
const base: FMSFlightPlan = {
  version: 1100,
  departure: { icao: 'EHAM' },
  arrival: { icao: 'EGLL', runway: '27L' },
  waypoints: [
    { type: 1, id: 'EHAM', via: 'ADEP', altitude: 0, latitude: 52.3086, longitude: 4.7639 },
    { type: 3, id: 'LAM', via: 'DRCT', altitude: 24000, latitude: 51.6461, longitude: 0.1517 },
    { type: 1, id: 'EGLL', via: 'ADES', altitude: 0, latitude: 51.4775, longitude: -0.4614 },
  ],
};

describe('a plan with a custom final', () => {
  const approach = customApproach(EGLL_27L, CUSTOM_FINAL_DEFAULT);

  it('flies the route direct to the start of the final, then the runway', () => {
    const plan = composePlan(base, { approach });
    expect(plan.waypoints.map((w) => [w.id, w.via, w.type])).toEqual([
      ['EHAM', 'ADEP', 1],
      ['LAM', 'DRCT', 3],
      ['RW27L+3', 'DRCT', 28],
      ['RW27L', CUSTOM_FINAL_NAME, 28],
      ['EGLL', 'ADES', 1],
    ]);
    expect(plan.waypoints[2]).toMatchObject({ altitude: 1080, constraintLabel: '1080' });
  });

  it('names no approach in the plan, which the simulator would not find', () => {
    const plan = composePlan(base, { approach });
    expect(plan.arrival).toMatchObject({ icao: 'EGLL', runway: '27L' });
    expect(plan.arrival.approach).toBeUndefined();
    expect(plan.arrival.approachTransition).toBeUndefined();
  });

  it('saves the start of the final as a coordinate waypoint before the airport', () => {
    const plan = planForFile(base, { approach });
    expect(plan.waypoints.map((w) => w.id)).toEqual(['EHAM', 'LAM', 'RW27L+3', 'EGLL']);
    const text = serializeFms(plan);
    expect(text).toContain('DESRWY RW27L');
    expect(text).not.toContain('APP ');
    expect(text).toMatch(/^28 RW27L\+3 DRCT 1080\.000000 51\.4651\d+ -0\.3538\d+$/m);
  });

  it('leaves the final out of a route line', () => {
    expect(planForRoute(base, { approach }).waypoints.map((w) => w.id)).toEqual([
      'EHAM',
      'LAM',
      'EGLL',
    ]);
  });
});

describe('choosing the custom final', () => {
  const approach = customApproach(EGLL_27L, CUSTOM_FINAL_DEFAULT);
  const choice = { name: CUSTOM_FINAL_NAME, transition: null };

  it('is found by its name for the runway it was built for, and for no other', () => {
    expect(matchProcedure([approach], choice, '27L')).toBe(approach);
    expect(matchProcedure([approach], choice, '09R')).toBeUndefined();
  });

  it('is never suggested: only the pilot picks it', () => {
    const suggestion = suggestProcedures({
      sids: [],
      stars: [],
      approaches: [approach],
      arrivalRunway: '27L',
      approachPreference: 'precision',
    });
    expect(suggestion.approach).toBeUndefined();
  });
});
