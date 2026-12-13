import { describe, expect, it } from 'vitest';
import {
  CLASS_PERFORMANCE,
  type ProfileWaypointInput,
  computeRouteProfile,
  legSafeAltitudes,
  safeAltitudeFt,
} from './routeProfile';

/** Waypoints along the equator, one per entry, `nm` east of the first. */
const along = (ids: string[], nmEach: number, extra: Partial<ProfileWaypointInput>[] = []) =>
  ids.map((id, i): ProfileWaypointInput => ({
    id,
    latitude: 0,
    longitude: (i * nmEach) / 60,
    via: i === 0 ? 'ADEP' : i === ids.length - 1 ? 'ADES' : 'DRCT',
    ...extra[i],
  }));

const jet = CLASS_PERFORMANCE.jet;

describe('computeRouteProfile', () => {
  it('climbs at the class gradient to cruise, holds it, and descends to the destination', () => {
    // 300 NM at 30 000 ft: TOC at 30000 / climb gradient, TOD that far back from the end.
    const wps = along(['EGLL', 'A', 'B', 'EHAM'], 100);
    const profile = computeRouteProfile(wps, 30000, jet);
    const total = profile.totalDistanceNm; // a degree on the equator is 60.04 NM, not 60
    expect(profile.errors).toEqual([]);
    expect(profile.cruiseReached).toBe(true);
    expect(profile.tocDistanceNm).toBeCloseTo(30000 / jet.climbFtPerNm, 1);
    expect(profile.todDistanceNm).toBeCloseTo(total - 30000 / jet.descentFtPerNm, 1);
    // The input fixes keep their planned altitude: A and B are in cruise here.
    expect(profile.altitudesFt).toEqual([0, 30000, 30000, 0]);
    // TOC and TOD are inserted as points, in order, with their stage.
    const idents = profile.points.map((p) => p.ident);
    expect(idents).toEqual(['EGLL', 'TOC', 'A', 'B', 'TOD', 'EHAM']);
    const toc = profile.points.find((p) => p.isTopOfClimb)!;
    expect(toc.altitudeFt).toBe(30000);
    expect(toc.stage).toBe('CRZ');
    expect(profile.points[0]!.stage).toBe('CLB');
    expect(profile.points[profile.points.length - 1]!.stage).toBe('DSC');
    expect(profile.totalDistanceNm).toBeCloseTo(300, 0);
  });

  it('peaks where climb meets descent when the plan is too short to reach cruise', () => {
    const wps = along(['A', 'B'], 60);
    const profile = computeRouteProfile(wps, 30000, jet);
    expect(profile.cruiseReached).toBe(false);
    expect(profile.errors).toContain('cruiseNotReached');
    // climb * d = descent * (total - d)
    const d =
      (jet.descentFtPerNm * profile.totalDistanceNm) / (jet.climbFtPerNm + jet.descentFtPerNm);
    expect(profile.tocDistanceNm).toBeCloseTo(d, 1);
    expect(profile.todDistanceNm).toBeCloseTo(d, 1);
    const peak = profile.points.find((p) => p.isTopOfClimb)!;
    expect(peak.altitudeFt).toBeCloseTo(jet.climbFtPerNm * d, 0);
    expect(peak.isTopOfDescent).toBe(true);
  });

  it('honours an at-altitude restriction on a departure fix and climbs on from there', () => {
    const wps = along(['EGLL', 'SID1', 'B', 'EHAM'], 100, [
      {},
      {
        via: 'MODM1J',
        procedure: 'sid',
        constraint: { descriptor: '@', altitude1: 8000, altitude2: null },
      },
    ]);
    const profile = computeRouteProfile(wps, 30000, jet);
    expect(profile.altitudesFt[1]).toBe(8000);
    // From 8000 at the fix the remaining 22000 ft take 22000 / gradient NM.
    expect(profile.tocDistanceNm).toBeCloseTo(
      profile.distancesNm[1]! + 22000 / jet.climbFtPerNm,
      1
    );
  });

  it('keeps an at-or-below arrival restriction and descends from it', () => {
    const wps = along(['EGLL', 'A', 'STAR1', 'EHAM'], 100, [
      {},
      {},
      {
        via: 'MOLI2A',
        procedure: 'star',
        constraint: { descriptor: '-', altitude1: 10000, altitude2: null },
      },
    ]);
    const profile = computeRouteProfile(wps, 30000, jet);
    expect(profile.altitudesFt[2]).toBe(10000);
    // TOD sits where the cruise meets the descent into the 10000 ft fix.
    expect(profile.todDistanceNm).toBeCloseTo(
      profile.distancesNm[2]! - 20000 / jet.descentFtPerNm,
      1
    );
  });

  it('starts and ends at the airport elevations', () => {
    const wps = along(['LFLJ', 'A', 'LSGG'], 150, [
      { elevationFt: 6000 },
      {},
      { elevationFt: 1400 },
    ]);
    const profile = computeRouteProfile(wps, 30000, jet);
    expect(profile.altitudesFt[0]).toBe(6000);
    expect(profile.altitudesFt[2]).toBe(1400);
    expect(profile.tocDistanceNm).toBeCloseTo(24000 / jet.climbFtPerNm, 1);
  });

  it('reports a plan that is too short or a cruise that is too low instead of drawing one', () => {
    expect(computeRouteProfile(along(['A', 'B'], 0.2), 30000, jet).errors).toContain('tooShort');
    expect(computeRouteProfile(along(['A', 'B'], 100), 50, jet).errors).toContain('cruiseTooLow');
    expect(computeRouteProfile(along(['A'], 0), 30000, jet).errors).toContain('tooShort');
  });
});

describe('safe altitudes', () => {
  it('adds the 1000 ft ground buffer and rounds up to the next 500 ft', () => {
    expect(safeAltitudeFt(4321)).toBe(5500);
    expect(safeAltitudeFt(0)).toBe(1000);
    expect(safeAltitudeFt(4500)).toBe(5500);
  });

  it('gives one safe altitude per leg and the highest as the route minimum', () => {
    expect(legSafeAltitudes([120, 4321, 8900])).toEqual({
      perLegFt: [1500, 5500, 10000],
      routeFt: 10000,
    });
    expect(legSafeAltitudes([])).toEqual({ perLegFt: [], routeFt: null });
  });
});

describe('computeRouteProfile with step climbs', () => {
  // 900 NM, a fix every 100 NM; the jet climbs 400 ft/NM and descends 320 ft/NM.
  const ids = ['EGLL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'LEMD'];
  const wps = along(ids, 100);

  it('climbs from the fix to the new level and descends from the last level', () => {
    const profile = computeRouteProfile(wps, 30000, jet, [{ waypointIndex: 3, altitudeFt: 34000 }]);
    const total = profile.totalDistanceNm;
    const stepAt = profile.distancesNm[3]!;
    expect(profile.errors).toEqual([]);
    expect(profile.ignoredSteps).toEqual([]);
    expect(profile.finalCruiseFt).toBe(34000);
    expect(profile.tocDistanceNm).toBeCloseTo(30000 / jet.climbFtPerNm, 1);
    expect(profile.todDistanceNm).toBeCloseTo(total - 34000 / jet.descentFtPerNm, 1);
    // C is still at the first level; the climb ends 4000 / 400 = 10 NM after it.
    expect(profile.altitudesFt.slice(1, 8)).toEqual([
      30000, 30000, 30000, 34000, 34000, 34000, 34000,
    ]);
    expect(profile.stepRamps).toHaveLength(1);
    expect(profile.stepRamps[0]!.climb).toBe(true);
    expect(profile.stepRamps[0]!.fromNm).toBeCloseTo(stepAt, 6);
    expect(profile.stepRamps[0]!.toNm).toBeCloseTo(stepAt + 10, 6);
    const idents = profile.points.map((p) => p.ident);
    expect(idents).toEqual([
      'EGLL',
      'TOC',
      'A',
      'B',
      'C',
      'FL340',
      'D',
      'E',
      'F',
      'G',
      'TOD',
      'H',
      'LEMD',
    ]);
    const levelOff = profile.points.find((p) => p.isLevelOff)!;
    expect(levelOff.altitudeFt).toBe(34000);
    expect(levelOff.distanceNm).toBeCloseTo(stepAt + 10, 6);
    expect(profile.points.find((p) => p.isTopOfDescent)!.altitudeFt).toBe(34000);
  });

  it('steps down at the descent gradient', () => {
    const profile = computeRouteProfile(wps, 36000, jet, [{ waypointIndex: 4, altitudeFt: 32000 }]);
    const ramp = profile.stepRamps[0]!;
    expect(ramp.climb).toBe(false);
    expect(ramp.toNm - ramp.fromNm).toBeCloseTo(4000 / jet.descentFtPerNm, 6);
    expect(profile.altitudesFt[4]).toBe(36000);
    expect(profile.altitudesFt[5]).toBe(32000);
    expect(profile.todDistanceNm).toBeCloseTo(
      profile.totalDistanceNm - 32000 / jet.descentFtPerNm,
      1
    );
  });

  it('takes several steps in turn', () => {
    const profile = computeRouteProfile(wps, 30000, jet, [
      { waypointIndex: 2, altitudeFt: 32000 },
      { waypointIndex: 5, altitudeFt: 36000 },
    ]);
    expect(profile.ignoredSteps).toEqual([]);
    expect(profile.altitudesFt.slice(1, 8)).toEqual([
      30000, 30000, 32000, 32000, 32000, 36000, 36000,
    ]);
    expect(profile.finalCruiseFt).toBe(36000);
  });

  it('ignores a step that starts before the top of climb', () => {
    // TOC is 75 NM out; a step at the departure's first fix would start in the climb.
    const short = along(['EGLL', 'X', 'A', 'B', 'C', 'LEMD'], 60);
    const profile = computeRouteProfile(short, 30000, jet, [
      { waypointIndex: 1, altitudeFt: 34000 },
    ]);
    expect(profile.ignoredSteps).toEqual([0]);
    expect(profile.stepRamps).toEqual([]);
    expect(profile.finalCruiseFt).toBe(30000);
    expect(profile.altitudesFt).toEqual(computeRouteProfile(short, 30000, jet).altitudesFt);
  });

  it('ignores a step that could not level off before the descent starts', () => {
    // From H, 100 NM out, the descent from 34 000 ft has already begun.
    const profile = computeRouteProfile(wps, 30000, jet, [
      { waypointIndex: 3, altitudeFt: 32000 },
      { waypointIndex: 8, altitudeFt: 34000 },
    ]);
    expect(profile.ignoredSteps).toEqual([1]);
    expect(profile.finalCruiseFt).toBe(32000);
    expect(profile.stepRamps).toHaveLength(1);
  });

  it('ignores a step to the level already flown, and every step when cruise is not reached', () => {
    const same = computeRouteProfile(wps, 30000, jet, [{ waypointIndex: 3, altitudeFt: 30000 }]);
    expect(same.ignoredSteps).toEqual([0]);
    const short = along(['EGLL', 'A', 'EHAM'], 30);
    const low = computeRouteProfile(short, 30000, jet, [{ waypointIndex: 1, altitudeFt: 34000 }]);
    expect(low.ignoredSteps).toEqual([0]);
    expect(low.errors).toEqual(['cruiseNotReached']);
  });

  it('is the same profile as before without steps', () => {
    const plain = computeRouteProfile(wps, 30000, jet);
    expect(plain.stepRamps).toEqual([]);
    expect(plain.ignoredSteps).toEqual([]);
    expect(plain.finalCruiseFt).toBe(30000);
    expect(plain.points.some((p) => p.isLevelOff)).toBe(false);
  });
});
