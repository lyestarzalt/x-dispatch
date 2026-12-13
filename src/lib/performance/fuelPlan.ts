/**
 * Time and fuel for a planned route from a performance profile: each stage of the vertical
 * profile flown at its own speed and fuel flow, then the fuel policy on top. Distances come
 * from the route profile, so the plan agrees with the TOC and TOD drawn on the map.
 */
import type { LatLon } from '@/lib/flightplan/builder/geometry';
import type {
  ProfilePerformance,
  ProfileStage,
  RouteProfile,
} from '@/lib/flightplan/profile/routeProfile';
import type { Feet, Knots, Minutes, NauticalMiles, Pounds } from '@/types/units';
import type { AircraftPerformance, LevelStage } from './types';

export interface StagePlan {
  distanceNm: NauticalMiles;
  minutes: Minutes;
  fuelLbs: Pounds;
}

/** The wind along a leg as its tailwind component (negative for a headwind). */
export type TailwindAt = (from: LatLon, to: LatLon, altitudeFt: Feet) => Knots;

/** One line of the nav log: the leg flown to a point, and the state on reaching it. */
export interface FuelLeg {
  ident: string;
  /** Index into the plan's waypoints; null for TOC and TOD. */
  waypointIndex: number | null;
  isTopOfClimb: boolean;
  isTopOfDescent: boolean;
  /** Where a step climb or descent reaches its new level. */
  isLevelOff: boolean;
  /** Stage the leg is flown in; a step climb is flown as climb, a step down as descent. */
  stage: ProfileStage;
  altitudeFt: Feet;
  distanceNm: NauticalMiles;
  totalNm: NauticalMiles;
  /** Null in still air. */
  tailwindKt: Knots | null;
  groundSpeedKt: Knots;
  minutes: Minutes;
  elapsedMinutes: Minutes;
  fuelLbs: Pounds;
  /** In the tanks on reaching the point: block, less taxi, less the trip burn so far. */
  fuelRemainingLbs: Pounds;
}

export interface FuelPlan {
  climb: StagePlan;
  cruise: StagePlan;
  descent: StagePlan;
  /** Departure to destination, no taxi. */
  tripMinutes: Minutes;
  tripFuelLbs: Pounds;
  contingencyFuelLbs: Pounds;
  /** Null when no alternate was given. */
  alternate: StagePlan | null;
  reserveFuelLbs: Pounds;
  extraFuelLbs: Pounds;
  taxiFuelLbs: Pounds;
  /** Everything above: what goes in the tanks. */
  blockFuelLbs: Pounds;
  /** Block fuel is more than the tanks hold. */
  exceedsUsableFuel: boolean;
  /** The nav log, departure first; empty when the route profile has no points. */
  legs: FuelLeg[];
  /** Tailwind averaged over the trip distance; null in still air. */
  averageTailwindKt: Knots | null;
}

/** A headwind slows the aircraft, never below this share of its true airspeed. */
const MIN_GROUND_SPEED_SHARE = 0.3;

/** The profile's gradients and speeds, the shape the vertical profile is computed from. */
export function profilePerformanceOf(perf: AircraftPerformance): ProfilePerformance {
  return {
    climbFtPerNm: (perf.climb.verticalSpeedFpm * 60) / perf.climb.speedKt,
    descentFtPerNm: (perf.descent.verticalSpeedFpm * 60) / perf.descent.speedKt,
    climbKt: perf.climb.speedKt,
    cruiseKt: perf.cruise.speedKt,
    descentKt: perf.descent.speedKt,
  };
}

function stage(distanceNm: number, figures: LevelStage): StagePlan {
  const hours = figures.speedKt > 0 ? distanceNm / figures.speedKt : 0;
  return {
    distanceNm: distanceNm as NauticalMiles,
    minutes: (hours * 60) as Minutes,
    fuelLbs: (hours * figures.fuelFlowLbsPerHour) as Pounds,
  };
}

interface LegDraft extends Omit<FuelLeg, 'elapsedMinutes' | 'fuelRemainingLbs'> {}

/** Each leg between profile points flown at its stage's figures and the wind on it. */
function flyLegs(
  perf: AircraftPerformance,
  route: RouteProfile,
  toc: number,
  tod: number,
  tailwindAt: TailwindAt | undefined
): LegDraft[] {
  const points = route.points;
  const legs: LegDraft[] = [];
  points.forEach((point, i) => {
    const base = {
      ident: point.ident,
      waypointIndex: point.waypointIndex,
      isTopOfClimb: point.isTopOfClimb,
      isTopOfDescent: point.isTopOfDescent,
      isLevelOff: point.isLevelOff === true,
      altitudeFt: point.altitudeFt,
      totalNm: point.distanceNm,
    };
    const prev = points[i - 1];
    if (!prev) {
      legs.push({
        ...base,
        stage: point.stage,
        distanceNm: 0 as NauticalMiles,
        tailwindKt: null,
        groundSpeedKt: 0 as Knots,
        minutes: 0 as Minutes,
        fuelLbs: 0 as Pounds,
      });
      return;
    }
    const distanceNm = Math.max(0, point.distanceNm - prev.distanceNm);
    const mid = (point.distanceNm + prev.distanceNm) / 2;
    const ramp = route.stepRamps.find((r) => mid > r.fromNm && mid < r.toNm);
    const stage: ProfileStage =
      mid < toc ? 'CLB' : mid > tod ? 'DSC' : ramp ? (ramp.climb ? 'CLB' : 'DSC') : 'CRZ';
    const figures = stage === 'CLB' ? perf.climb : stage === 'DSC' ? perf.descent : perf.cruise;
    const altitudeFt = ((point.altitudeFt + prev.altitudeFt) / 2) as Feet;
    const tailwindKt = tailwindAt ? tailwindAt(prev, point, altitudeFt) : null;
    const groundSpeedKt = Math.max(
      figures.speedKt + (tailwindKt ?? 0),
      figures.speedKt * MIN_GROUND_SPEED_SHARE
    );
    const hours = groundSpeedKt > 0 ? distanceNm / groundSpeedKt : 0;
    legs.push({
      ...base,
      stage,
      distanceNm: distanceNm as NauticalMiles,
      tailwindKt,
      groundSpeedKt: groundSpeedKt as Knots,
      minutes: (hours * 60) as Minutes,
      fuelLbs: (hours * figures.fuelFlowLbsPerHour) as Pounds,
    });
  });
  return legs;
}

function sumStage(legs: LegDraft[], stage: ProfileStage): StagePlan {
  const inStage = legs.filter((l, i) => i > 0 && l.stage === stage);
  return {
    distanceNm: inStage.reduce((s, l) => s + l.distanceNm, 0) as NauticalMiles,
    minutes: inStage.reduce((s, l) => s + l.minutes, 0) as Minutes,
    fuelLbs: inStage.reduce((s, l) => s + l.fuelLbs, 0) as Pounds,
  };
}

/**
 * Time and fuel for the route. With the route's points each leg is flown on its own, with the
 * wind when `tailwindAt` is given, and becomes a nav log line; without points each stage is
 * flown whole in still air.
 */
export function planFuel(
  perf: AircraftPerformance,
  route: RouteProfile,
  alternateDistanceNm: NauticalMiles | null = null,
  tailwindAt?: TailwindAt
): FuelPlan {
  const total = route.totalDistanceNm;
  const toc = route.tocDistanceNm ?? total;
  const tod = route.todDistanceNm ?? toc;
  const drafts = route.points.length >= 2 ? flyLegs(perf, route, toc, tod, tailwindAt) : [];
  const climb = drafts.length ? sumStage(drafts, 'CLB') : stage(toc, perf.climb);
  const cruise = drafts.length
    ? sumStage(drafts, 'CRZ')
    : stage(Math.max(0, tod - toc), perf.cruise);
  const descent = drafts.length
    ? sumStage(drafts, 'DSC')
    : stage(Math.max(0, total - tod), perf.descent);
  const tripMinutes = (climb.minutes + cruise.minutes + descent.minutes) as Minutes;
  const tripFuelLbs = (climb.fuelLbs + cruise.fuelLbs + descent.fuelLbs) as Pounds;
  const contingencyFuelLbs = (tripFuelLbs * (perf.contingencyPercent / 100)) as Pounds;
  const alternateFigures: LevelStage =
    perf.alternate.speedKt > 0 && perf.alternate.fuelFlowLbsPerHour > 0
      ? perf.alternate
      : perf.cruise;
  const alternate =
    alternateDistanceNm === null ? null : stage(alternateDistanceNm, alternateFigures);
  const blockFuelLbs = (tripFuelLbs +
    contingencyFuelLbs +
    (alternate?.fuelLbs ?? 0) +
    perf.reserveFuelLbs +
    perf.extraFuelLbs +
    perf.taxiFuelLbs) as Pounds;
  let elapsed = 0;
  let burned = 0;
  const legs: FuelLeg[] = drafts.map((leg) => {
    elapsed += leg.minutes;
    burned += leg.fuelLbs;
    return {
      ...leg,
      elapsedMinutes: elapsed as Minutes,
      fuelRemainingLbs: (blockFuelLbs - perf.taxiFuelLbs - burned) as Pounds,
    };
  });
  const windy = drafts.filter((l) => l.tailwindKt !== null && l.distanceNm > 0);
  const windNm = windy.reduce((s, l) => s + l.distanceNm, 0);
  const averageTailwindKt =
    windNm > 0
      ? ((windy.reduce((s, l) => s + (l.tailwindKt ?? 0) * l.distanceNm, 0) / windNm) as Knots)
      : null;
  return {
    climb,
    cruise,
    descent,
    tripMinutes,
    tripFuelLbs,
    contingencyFuelLbs,
    alternate,
    reserveFuelLbs: perf.reserveFuelLbs,
    extraFuelLbs: perf.extraFuelLbs,
    taxiFuelLbs: perf.taxiFuelLbs,
    blockFuelLbs,
    exceedsUsableFuel: perf.usableFuelLbs > 0 && blockFuelLbs > perf.usableFuelLbs,
    legs,
    averageTailwindKt,
  };
}
