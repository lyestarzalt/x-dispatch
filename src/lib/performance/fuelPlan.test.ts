import { describe, expect, it } from 'vitest';
import {
  type ProfileWaypointInput,
  type RouteProfile,
  computeRouteProfile,
} from '@/lib/flightplan/profile/routeProfile';
import type { Feet, Knots, NauticalMiles } from '@/types/units';
import { planFuel, profilePerformanceOf } from './fuelPlan';
import type { AircraftPerformance } from './types';

const JET: AircraftPerformance = {
  name: 'Jet',
  aircraftType: 'B738',
  description: '',
  fuelType: 'jet',
  fuelAsVolume: false,
  usableFuelLbs: 46000,
  reserveFuelLbs: 6000,
  taxiFuelLbs: 600,
  extraFuelLbs: 500,
  contingencyPercent: 5,
  minRunwayLengthFt: 6000,
  runwayType: 'HARD',
  climb: { speedKt: 300, fuelFlowLbsPerHour: 9000, verticalSpeedFpm: 2000 },
  cruise: { speedKt: 450, fuelFlowLbsPerHour: 5400 },
  descent: { speedKt: 300, fuelFlowLbsPerHour: 2400, verticalSpeedFpm: 1500 },
  alternate: { speedKt: 0, fuelFlowLbsPerHour: 0 },
};

/** Only the distances matter to the fuel plan. */
function route(totalNm: number, tocNm: number | null, todNm: number | null): RouteProfile {
  return {
    points: [],
    altitudesFt: [],
    distancesNm: [],
    tocDistanceNm: tocNm as NauticalMiles | null,
    todDistanceNm: todNm as NauticalMiles | null,
    totalDistanceNm: totalNm as NauticalMiles,
    cruiseReached: tocNm !== null && todNm !== null && tocNm < todNm,
    stepRamps: [],
    finalCruiseFt: 0,
    ignoredSteps: [],
    errors: [],
  };
}

describe('profilePerformanceOf', () => {
  it('turns rate and speed into the gradient the vertical profile is drawn with', () => {
    expect(profilePerformanceOf(JET)).toEqual({
      climbFtPerNm: 400,
      descentFtPerNm: 300,
      climbKt: 300,
      cruiseKt: 450,
      descentKt: 300,
    });
  });
});

describe('planFuel', () => {
  it('flies each stage at its own speed and flow, then adds the policy', () => {
    // 600 NM: 60 NM climb at 300 kt is 12 min and 1800 lb, 480 NM cruise at 450 kt is 64 min
    // and 5760 lb, 60 NM descent at 300 kt is 12 min and 480 lb.
    const plan = planFuel(JET, route(600, 60, 540));
    expect(plan.climb).toEqual({ distanceNm: 60, minutes: 12, fuelLbs: 1800 });
    expect(plan.cruise.minutes).toBeCloseTo(64, 6);
    expect(plan.cruise.fuelLbs).toBeCloseTo(5760, 6);
    expect(plan.descent).toEqual({ distanceNm: 60, minutes: 12, fuelLbs: 480 });
    expect(plan.tripMinutes).toBeCloseTo(88, 6);
    expect(plan.tripFuelLbs).toBeCloseTo(8040, 6);
    expect(plan.contingencyFuelLbs).toBeCloseTo(402, 6);
    expect(plan.alternate).toBeNull();
    expect(plan.blockFuelLbs).toBeCloseTo(8040 + 402 + 6000 + 500 + 600, 6);
    expect(plan.exceedsUsableFuel).toBe(false);
  });

  it('uses the cruise figures for the alternate when the profile gives none', () => {
    const plan = planFuel(JET, route(600, 60, 540), 90 as NauticalMiles);
    expect(plan.alternate?.minutes).toBeCloseTo(12, 6);
    expect(plan.alternate?.fuelLbs).toBeCloseTo(1080, 6);
    const own = planFuel(
      { ...JET, alternate: { speedKt: 300, fuelFlowLbsPerHour: 6000 } },
      route(600, 60, 540),
      90 as NauticalMiles
    );
    expect(own.alternate?.minutes).toBeCloseTo(18, 6);
    expect(own.alternate?.fuelLbs).toBeCloseTo(1800, 6);
    expect(own.blockFuelLbs - plan.blockFuelLbs).toBeCloseTo(720, 6);
  });

  it('has no cruise when the climb meets the descent first', () => {
    const plan = planFuel(JET, route(100, 55, 55));
    expect(plan.cruise).toEqual({ distanceNm: 0, minutes: 0, fuelLbs: 0 });
    expect(plan.climb.distanceNm).toBe(55);
    expect(plan.descent.distanceNm).toBe(45);
  });

  it('treats a profile without TOC and TOD as all climb', () => {
    const plan = planFuel(JET, route(0.2, null, null));
    expect(plan.climb.distanceNm).toBeCloseTo(0.2, 6);
    expect(plan.cruise.distanceNm).toBe(0);
    expect(plan.descent.distanceNm).toBe(0);
  });

  it('flags block fuel beyond the tanks', () => {
    expect(planFuel(JET, route(4000, 60, 3940)).exceedsUsableFuel).toBe(true);
    expect(planFuel({ ...JET, usableFuelLbs: 0 }, route(4000, 60, 3940)).exceedsUsableFuel).toBe(
      false
    );
  });
});

/**
 * A route due east along the equator with its points: departure, TOC at 60 NM, a fix at
 * 300 NM, TOD at 540 NM, arrival at 600 NM.
 */
function pointRoute(): RouteProfile {
  const at = (nm: number) => nm / 60; // degrees of longitude on the equator
  const point = (
    ident: string,
    nm: number,
    altitudeFt: number,
    stage: 'CLB' | 'CRZ' | 'DSC',
    extra: Partial<RouteProfile['points'][number]> = {}
  ) => ({
    ident,
    latitude: 0,
    longitude: at(nm),
    distanceNm: nm as NauticalMiles,
    altitudeFt: altitudeFt as Feet,
    stage,
    isTopOfClimb: false,
    isTopOfDescent: false,
    waypointIndex: null,
    ...extra,
  });
  return {
    ...route(600, 60, 540),
    points: [
      point('DEP', 0, 0, 'CLB', { waypointIndex: 0 }),
      point('TOC', 60, 24000, 'CRZ', { isTopOfClimb: true }),
      point('MID', 300, 24000, 'CRZ', { waypointIndex: 1 }),
      point('TOD', 540, 24000, 'CRZ', { isTopOfDescent: true }),
      point('ARR', 600, 0, 'DSC', { waypointIndex: 2 }),
    ],
  };
}

describe('planFuel leg by leg', () => {
  it('gives the same trip in still air as the stage sums', () => {
    const byStage = planFuel(JET, route(600, 60, 540));
    const byLeg = planFuel(JET, pointRoute());
    expect(byLeg.tripMinutes).toBeCloseTo(byStage.tripMinutes, 6);
    expect(byLeg.tripFuelLbs).toBeCloseTo(byStage.tripFuelLbs, 6);
    expect(byLeg.legs.map((l) => l.ident)).toEqual(['DEP', 'TOC', 'MID', 'TOD', 'ARR']);
    expect(byLeg.averageTailwindKt).toBeNull();
  });

  it('logs each leg with the fuel left on arrival at its end', () => {
    const plan = planFuel(JET, pointRoute());
    const [dep, toc, , , arr] = plan.legs;
    expect(dep!.fuelRemainingLbs).toBeCloseTo(plan.blockFuelLbs - plan.taxiFuelLbs, 6);
    expect(toc!.distanceNm).toBe(60);
    expect(toc!.minutes).toBeCloseTo(12, 6);
    expect(toc!.fuelLbs).toBeCloseTo(1800, 6);
    expect(arr!.totalNm).toBe(600);
    expect(arr!.elapsedMinutes).toBeCloseTo(plan.tripMinutes, 6);
    expect(arr!.fuelRemainingLbs).toBeCloseTo(
      plan.blockFuelLbs - plan.taxiFuelLbs - plan.tripFuelLbs,
      6
    );
  });

  it('slows every leg by the headwind and burns the extra time', () => {
    // 50 kt on the nose everywhere: cruise 480 NM at 400 kt is 72 min instead of 64.
    const plan = planFuel(JET, pointRoute(), null, () => -50 as Knots);
    expect(plan.cruise.minutes).toBeCloseTo(72, 6);
    expect(plan.cruise.fuelLbs).toBeCloseTo(6480, 6);
    expect(plan.climb.minutes).toBeCloseTo(14.4, 6);
    expect(plan.averageTailwindKt).toBeCloseTo(-50, 6);
    expect(plan.legs[2]!.groundSpeedKt).toBe(400);
  });

  it('never lets a headwind stop the aircraft', () => {
    const plan = planFuel(JET, pointRoute(), null, () => -1000 as Knots);
    expect(Number.isFinite(plan.tripMinutes)).toBe(true);
    expect(plan.legs.slice(1).every((l) => l.groundSpeedKt > 0)).toBe(true);
  });
});

describe('planFuel with a step climb', () => {
  // 900 NM along the equator, a fix every 100 NM, a step from FL300 to FL340 at the fourth.
  const ids = ['EGLL', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'LEMD'];
  const wps = ids.map((id, i): ProfileWaypointInput => ({
    id,
    latitude: 0,
    longitude: (i * 100) / 60,
    via: i === 0 ? 'ADEP' : i === ids.length - 1 ? 'ADES' : 'DRCT',
  }));
  const perf = profilePerformanceOf(JET);
  const stepped = computeRouteProfile(wps, 30000 as Feet, perf, [
    { waypointIndex: 3, altitudeFt: 34000 as Feet },
  ]);

  it('flies the step at the climb figures and lists where it levels off', () => {
    const plan = planFuel(JET, stepped);
    const levelOff = plan.legs.find((l) => l.isLevelOff)!;
    expect(levelOff.ident).toBe('FL340');
    expect(levelOff.stage).toBe('CLB');
    expect(levelOff.groundSpeedKt).toBe(JET.climb.speedKt);
    // 4000 ft at 2000 fpm is two minutes of climb.
    expect(levelOff.minutes).toBeCloseTo(2, 1);
    expect(levelOff.fuelLbs).toBeCloseTo((2 / 60) * JET.climb.fuelFlowLbsPerHour, 0);
    const after = plan.legs[plan.legs.indexOf(levelOff) + 1]!;
    expect(after.stage).toBe('CRZ');
    expect(after.altitudeFt).toBe(34000);
  });

  it('counts the step in the climb and keeps the distances whole', () => {
    const flat = planFuel(JET, computeRouteProfile(wps, 30000 as Feet, perf));
    const plan = planFuel(JET, stepped);
    const total = plan.climb.distanceNm + plan.cruise.distanceNm + plan.descent.distanceNm;
    expect(total).toBeCloseTo(stepped.totalDistanceNm, 6);
    expect(plan.climb.minutes).toBeGreaterThan(flat.climb.minutes);
    // The descent starts from the higher level, so it is longer.
    expect(plan.descent.distanceNm).toBeGreaterThan(flat.descent.distanceNm);
  });
});
