/**
 * The planned vertical profile of a route: climb at a fixed gradient to the cruise altitude,
 * hold it, descend at a fixed gradient to the destination, bent by any published altitude
 * restrictions on procedure fixes. Top of climb and top of descent are where the climb and
 * descent lines meet the cruise; when they meet each other first the plan never reaches
 * cruise and peaks there instead. A step climb leaves the cruise level at its fix, at the climb
 * gradient (the descent gradient for a step down), and the descent then starts from the last
 * level. Safe altitudes come from the terrain under each leg plus a fixed buffer, rounded up.
 */
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import type { LatLon } from '@/lib/flightplan/builder/geometry';
import { bearingDeg, destinationPoint, greatCircleNm } from '@/lib/flightplan/builder/geometry';
import type { PlanStep } from '@/lib/flightplan/builder/stepClimbs';
import type { RangeRingCategory } from '@/types/layers';
import type { AltitudeConstraint } from '@/types/navigation';
import type { Feet, Knots, NauticalMiles } from '@/types/units';

export interface ProfileWaypointInput extends LatLon {
  id: string;
  via: string;
  /** Which procedure the fix belongs to, when any. */
  procedure?: 'sid' | 'star' | 'approach';
  /** Published altitude restriction, feet. */
  constraint?: AltitudeConstraint | null;
  /** Field elevation for the departure and destination airports, feet. */
  elevationFt?: Feet;
}

/** Climb and descent gradients plus speeds for a class of aircraft. */
export interface ProfilePerformance {
  climbFtPerNm: number;
  descentFtPerNm: number;
  climbKt: Knots;
  cruiseKt: Knots;
  descentKt: Knots;
}

/**
 * Class defaults until a real performance profile exists. Gradients are vertical speed x 60 /
 * speed, the reference's own formula, with typical figures per class.
 */
export const CLASS_PERFORMANCE: Record<RangeRingCategory, ProfilePerformance> = {
  jet: { climbFtPerNm: 400, descentFtPerNm: 320, climbKt: 300, cruiseKt: 450, descentKt: 300 },
  turboprop: {
    climbFtPerNm: 450,
    descentFtPerNm: 360,
    climbKt: 200,
    cruiseKt: 280,
    descentKt: 200,
  },
  prop: { climbFtPerNm: 300, descentFtPerNm: 270, climbKt: 100, cruiseKt: 130, descentKt: 110 },
};

export type ProfileStage = 'CLB' | 'CRZ' | 'DSC';
export type ProfileError = 'tooShort' | 'cruiseTooLow' | 'cruiseNotReached';

export interface ProfilePoint extends LatLon {
  distanceNm: NauticalMiles;
  altitudeFt: Feet;
  ident: string;
  stage: ProfileStage;
  isTopOfClimb: boolean;
  isTopOfDescent: boolean;
  /** Index into the input waypoints, or null for an inserted point (TOC, TOD, level-off). */
  waypointIndex: number | null;
  /** Where a step climb or descent reaches its new level. */
  isLevelOff?: boolean;
}

/** The stretch a step climb or descent takes, by distance along the route. */
export interface StepRamp {
  fromNm: NauticalMiles;
  toNm: NauticalMiles;
  fromFt: Feet;
  toFt: Feet;
  /** False for a step down. */
  climb: boolean;
}

export interface RouteProfile {
  points: ProfilePoint[];
  /** Planned altitude at each input waypoint, feet. */
  altitudesFt: Feet[];
  /** Cumulative distance to each input waypoint, NM. */
  distancesNm: NauticalMiles[];
  tocDistanceNm: NauticalMiles | null;
  todDistanceNm: NauticalMiles | null;
  totalDistanceNm: NauticalMiles;
  cruiseReached: boolean;
  errors: ProfileError[];
  /** The step climbs flown, in order; empty without steps. */
  stepRamps: StepRamp[];
  /** The level the descent starts from: the last step's, else the cruise altitude. */
  finalCruiseFt: Feet;
  /**
   * Steps left out, as indexes into the steps given: one that starts before the top of climb
   * or before the step before it has levelled off, one that could not level off before the
   * descent, one to the level already flown.
   */
  ignoredSteps: number[];
}

const MIN_PLAN_NM = 0.5;
const MIN_CRUISE_FT = 100;
/** Ground clearance added to the highest terrain under a leg. */
const GROUND_BUFFER_FT = 1000;
const ROUND_BUFFER_FT = 500;

/** A restriction applied to a computed altitude, the way the reference's profile does it. */
function applyRestriction(altitudeFt: Feet, c: AltitudeConstraint | null | undefined): number {
  if (!c || c.altitude1 === null) return altitudeFt;
  switch (c.descriptor) {
    case '@':
      return c.altitude1;
    case '+':
      return Math.max(altitudeFt, c.altitude1);
    case '-':
      return Math.min(altitudeFt, c.altitude1);
    case 'B': {
      // altitude1 is the upper bound, altitude2 the lower one.
      const lower = c.altitude2 ?? c.altitude1;
      return Math.min(c.altitude1, Math.max(lower, altitudeFt));
    }
    default:
      return altitudeFt;
  }
}

/** Where, along the leg from `a` to `b`, a line rising from `altA` to `altB` crosses `target`. */
function crossing(dA: number, altA: number, dB: number, altB: number, target: number): number {
  if (altB === altA) return dA;
  return dA + ((target - altA) / (altB - altA)) * (dB - dA);
}

function interpolate(a: LatLon, b: LatLon, fraction: number): LatLon {
  const legNm = greatCircleNm(a, b);
  if (legNm < 1e-6) return a;
  return destinationPoint(a, bearingDeg(a, b), legNm * fraction);
}

/** A distance this close to another counts as the same place. */
const SAME_PLACE_NM = 1e-6;

export function computeRouteProfile(
  waypoints: ProfileWaypointInput[],
  cruiseAltitudeFt: Feet,
  perf: ProfilePerformance,
  steps: readonly PlanStep[] = []
): RouteProfile {
  const n = waypoints.length;
  const distancesNm: NauticalMiles[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) total += greatCircleNm(waypoints[i - 1]!, waypoints[i]!);
    distancesNm.push(total);
  }

  const errors: ProfileError[] = [];
  if (n < 2 || total < MIN_PLAN_NM) errors.push('tooShort');
  if (cruiseAltitudeFt < MIN_CRUISE_FT) errors.push('cruiseTooLow');
  const empty: RouteProfile = {
    points: [],
    altitudesFt: [],
    distancesNm,
    tocDistanceNm: null,
    todDistanceNm: null,
    totalDistanceNm: total,
    cruiseReached: false,
    errors,
    stepRamps: [],
    finalCruiseFt: cruiseAltitudeFt,
    ignoredSteps: steps.map((_, i) => i),
  };
  if (errors.length > 0) return empty;

  // Climb forward from the departure elevation; the uncorrected line finds the TOC later.
  const climb: number[] = [];
  const climbRaw: number[] = [];
  const departureElev = waypoints[0]!.elevationFt ?? 0;
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      climb.push(departureElev);
      climbRaw.push(departureElev);
      continue;
    }
    const leg = distancesNm[i]! - distancesNm[i - 1]!;
    const raw = climb[i - 1]! + leg * perf.climbFtPerNm;
    climbRaw.push(raw);
    climb.push(applyRestriction(Math.min(cruiseAltitudeFt, raw), waypoints[i]!.constraint));
  }

  // Descend backwards from the destination elevation, from the level given.
  const destinationElev = waypoints[n - 1]!.elevationFt ?? 0;
  const descendFrom = (levelFt: number) => {
    const descent: number[] = new Array<number>(n);
    const descentRaw: number[] = new Array<number>(n);
    for (let i = n - 1; i >= 0; i--) {
      if (i === n - 1) {
        descent[i] = destinationElev;
        descentRaw[i] = destinationElev;
        continue;
      }
      const leg = distancesNm[i + 1]! - distancesNm[i]!;
      const raw = descent[i + 1]! + leg * perf.descentFtPerNm;
      descentRaw[i] = raw;
      descent[i] = applyRestriction(Math.min(levelFt, raw), waypoints[i]!.constraint);
    }
    // TOD: last leg whose descent leaves the level. A fix held below it by a restriction is
    // not a crossing.
    let tod: number | null = null;
    for (let i = n - 2; i >= 0 && tod === null; i--) {
      if (descent[i + 1]! < levelFt && descent[i]! >= levelFt) {
        tod = crossing(
          distancesNm[i + 1]!,
          descent[i + 1]!,
          distancesNm[i]!,
          descentRaw[i]!,
          levelFt
        );
      }
    }
    return { descent, descentRaw, tod };
  };

  // TOC: first leg whose climb reaches the cruise and is allowed to hold it there.
  let toc: number | null = null;
  for (let i = 1; i < n && toc === null; i++) {
    if (climb[i - 1]! < cruiseAltitudeFt && climb[i]! >= cruiseAltitudeFt) {
      toc = crossing(
        distancesNm[i - 1]!,
        climb[i - 1]!,
        distancesNm[i]!,
        climbRaw[i]!,
        cruiseAltitudeFt
      );
    }
  }

  let down = descendFrom(cruiseAltitudeFt);
  let stepRamps: StepRamp[] = [];
  let finalCruiseFt = cruiseAltitudeFt;
  const ignored = new Set<number>(steps.map((_, i) => i));
  if (steps.length > 0 && toc !== null && down.tod !== null && toc <= down.tod) {
    // Steps in route order. Each must start in level flight; when the last one could not level
    // off before the descent from its level, it is dropped and the rest tried again.
    let candidates = steps
      .map((step, index) => ({ ...step, index }))
      .filter(
        (s) => s.waypointIndex > 0 && s.waypointIndex < n - 1 && s.altitudeFt >= MIN_CRUISE_FT
      )
      .sort((a, b) => a.waypointIndex - b.waypointIndex);
    for (;;) {
      const ramps: StepRamp[] = [];
      const kept: typeof candidates = [];
      let level: number = cruiseAltitudeFt;
      let levelFrom: number = toc;
      for (const step of candidates) {
        const at = distancesNm[step.waypointIndex]!;
        if (at < levelFrom - SAME_PLACE_NM || step.altitudeFt === level) continue;
        const climbs = step.altitudeFt > level;
        const lengthNm =
          Math.abs(step.altitudeFt - level) / (climbs ? perf.climbFtPerNm : perf.descentFtPerNm);
        ramps.push({
          fromNm: at,
          toNm: at + lengthNm,
          fromFt: level,
          toFt: step.altitudeFt,
          climb: climbs,
        });
        kept.push(step);
        level = step.altitudeFt;
        levelFrom = at + lengthNm;
      }
      const tried = descendFrom(level);
      const last = ramps[ramps.length - 1];
      if (!last || (tried.tod !== null && last.toNm <= tried.tod + SAME_PLACE_NM)) {
        down = tried;
        stepRamps = ramps;
        finalCruiseFt = level;
        for (const step of kept) ignored.delete(step.index);
        break;
      }
      candidates = kept.slice(0, -1);
    }
  }
  const { descent, descentRaw } = down;
  let tod = down.tod;
  const ignoredSteps = [...ignored].sort((a, b) => a - b);

  /** The level flown at a distance between TOC and TOD. */
  const cruiseLevelAt = (d: number): number => {
    let level: number = cruiseAltitudeFt;
    for (const ramp of stepRamps) {
      if (d >= ramp.toNm) level = ramp.toFt;
      else if (d > ramp.fromNm) {
        return (
          ramp.fromFt + ((d - ramp.fromNm) / (ramp.toNm - ramp.fromNm)) * (ramp.toFt - ramp.fromFt)
        );
      } else break;
    }
    return level;
  };

  // With steps the climb ends at the first level and the descent starts from the last, so
  // each side is read on its own and the levels in between come from the steps.
  const altitudesFt =
    stepRamps.length > 0 && toc !== null && tod !== null
      ? climb.map((c, i) => {
          const d = distancesNm[i]!;
          return d < toc! ? c : d > tod! ? descent[i]! : cruiseLevelAt(d);
        })
      : climb.map((c, i) => Math.min(c, descent[i]!));

  let cruiseReached = toc !== null && tod !== null && toc <= tod;
  let peakAlt = cruiseAltitudeFt;
  if (!cruiseReached) {
    // The climb and descent lines meet below cruise: find the leg where the minimum switches.
    errors.push('cruiseNotReached');
    let peakDist = distancesNm[0]!;
    for (let i = 1; i < n; i++) {
      const dA = distancesNm[i - 1]!;
      const dB = distancesNm[i]!;
      const cA = climb[i - 1]!;
      const cB = climbRaw[i]!;
      const sA = descentRaw[i - 1]!;
      const sB = descent[i]!;
      if (cA <= sA && cB >= sB) {
        const denom = cB - cA - (sB - sA);
        const t = denom === 0 ? 0 : (sA - cA) / denom;
        peakDist = dA + t * (dB - dA);
        peakAlt = cA + t * (cB - cA);
        break;
      }
    }
    toc = peakDist;
    tod = peakDist;
    cruiseReached = false;
  }

  const stageAt = (d: number): ProfileStage => {
    if (toc !== null && d < toc) return 'CLB';
    if (tod !== null && d > tod) return 'DSC';
    return 'CRZ';
  };

  const points: ProfilePoint[] = [];
  const pushMarker = (
    dist: number,
    alt: number,
    ident: string,
    isToc: boolean,
    isTod: boolean,
    isLevelOff = false
  ) => {
    for (let i = 1; i < n; i++) {
      if (dist >= distancesNm[i - 1]! && dist <= distancesNm[i]!) {
        const legNm = distancesNm[i]! - distancesNm[i - 1]!;
        const f = legNm === 0 ? 0 : (dist - distancesNm[i - 1]!) / legNm;
        const pos = interpolate(waypoints[i - 1]!, waypoints[i]!, f);
        points.push({
          ...pos,
          distanceNm: dist,
          altitudeFt: alt,
          ident,
          stage: 'CRZ',
          isTopOfClimb: isToc,
          isTopOfDescent: isTod,
          waypointIndex: null,
          ...(isLevelOff && { isLevelOff }),
        });
        return;
      }
    }
  };
  for (let i = 0; i < n; i++) {
    const d = distancesNm[i]!;
    const prev = i > 0 ? distancesNm[i - 1]! : -1;
    if (toc !== null && toc > prev && toc < d) {
      pushMarker(toc, peakAlt, cruiseReached ? 'TOC' : 'TOC/TOD', true, !cruiseReached);
    }
    if (cruiseReached && tod !== null && tod > prev && tod < d && tod !== toc) {
      pushMarker(tod, finalCruiseFt, 'TOD', false, true);
    }
    for (const ramp of stepRamps) {
      if (ramp.toNm > prev + SAME_PLACE_NM && ramp.toNm < d - SAME_PLACE_NM) {
        pushMarker(ramp.toNm, ramp.toFt, formatLevel(ramp.toFt), false, false, true);
      }
    }
    const wp = waypoints[i]!;
    points.push({
      latitude: wp.latitude,
      longitude: wp.longitude,
      distanceNm: d,
      altitudeFt: altitudesFt[i]!,
      ident: wp.id,
      stage: stageAt(d),
      isTopOfClimb: false,
      isTopOfDescent: false,
      waypointIndex: i,
    });
  }
  // Markers sit between a TOC/TOD pair's neighbours in distance order already; make sure.
  points.sort((a, b) => a.distanceNm - b.distanceNm);

  return {
    points,
    altitudesFt,
    distancesNm,
    tocDistanceNm: toc,
    todDistanceNm: tod,
    totalDistanceNm: total,
    cruiseReached,
    errors,
    stepRamps,
    finalCruiseFt,
    ignoredSteps,
  };
}

/** Highest terrain plus the ground buffer, rounded up to the next 500 ft. */
export function safeAltitudeFt(maxElevationFt: Feet): Feet {
  return (Math.ceil((maxElevationFt + GROUND_BUFFER_FT) / ROUND_BUFFER_FT) *
    ROUND_BUFFER_FT) as Feet;
}

/** Safe altitude per leg from the highest terrain under each, and the route's minimum. */
export function legSafeAltitudes(maxElevationPerLegFt: number[]): {
  perLegFt: Feet[];
  routeFt: Feet | null;
} {
  const perLegFt = maxElevationPerLegFt.map(safeAltitudeFt);
  return { perLegFt, routeFt: perLegFt.length > 0 ? Math.max(...perLegFt) : null };
}
