/**
 * The plan's weights: zero fuel, takeoff and landing from the empty weight, the payload and
 * the fuel plan, each against the aircraft's limit; and the tank fill that loads a fuel figure.
 */
import type { Aircraft } from '@/types/aircraft';
import type { Pounds } from '@/types/units';
import type { FuelPlan } from './fuelPlan';

export interface WeightLimits {
  emptyLbs: Pounds | null;
  maxTakeoffLbs: Pounds | null;
  maxLandingLbs: Pounds | null;
  maxZeroFuelLbs: Pounds | null;
}

export interface WeightCheck {
  lbs: Pounds;
  /** Null when the aircraft's limit is not known. */
  limitLbs: Pounds | null;
  over: boolean;
}

export interface PlanWeights {
  payloadLbs: Pounds;
  zeroFuel: WeightCheck;
  takeoff: WeightCheck;
  landing: WeightCheck;
}

/**
 * The installed aircraft's own weights first (its `.acf` is what the sim flies), then the
 * type's from the profile source.
 */
export function weightLimitsFor(
  acf: Pick<Aircraft, 'emptyWeight' | 'maxWeight'> | null,
  type: WeightLimits | null
): WeightLimits {
  const own = (lbs: number | undefined) => (lbs && lbs > 0 ? (lbs as Pounds) : null);
  return {
    emptyLbs: own(acf?.emptyWeight) ?? type?.emptyLbs ?? null,
    maxTakeoffLbs: own(acf?.maxWeight) ?? type?.maxTakeoffLbs ?? null,
    maxLandingLbs: type?.maxLandingLbs ?? null,
    maxZeroFuelLbs: type?.maxZeroFuelLbs ?? null,
  };
}

function check(lbs: number, limitLbs: Pounds | null): WeightCheck {
  return { lbs: lbs as Pounds, limitLbs, over: limitLbs !== null && lbs > limitLbs };
}

/**
 * Zero fuel is empty plus payload, takeoff adds the block fuel less taxi, landing takes the
 * trip off again; null when the empty weight is not known.
 */
export function planWeights(
  limits: WeightLimits,
  payloadLbs: Pounds,
  fuel: FuelPlan
): PlanWeights | null {
  if (limits.emptyLbs === null) return null;
  const zeroFuel = limits.emptyLbs + payloadLbs;
  const takeoff = zeroFuel + fuel.blockFuelLbs - fuel.taxiFuelLbs;
  const landing = takeoff - fuel.tripFuelLbs;
  return {
    payloadLbs,
    zeroFuel: check(zeroFuel, limits.maxZeroFuelLbs),
    takeoff: check(takeoff, limits.maxTakeoffLbs),
    landing: check(landing, limits.maxLandingLbs),
  };
}

/**
 * Every tank filled to the same share so the total is the fuel asked for, capped at full;
 * one decimal of a percent.
 */
export function tankPercentagesForFuel(
  aircraft: Pick<Aircraft, 'maxFuel' | 'tankRatios'>,
  fuelLbs: Pounds
): number[] {
  const share =
    aircraft.maxFuel > 0 ? Math.min(100, Math.max(0, (fuelLbs / aircraft.maxFuel) * 100)) : 0;
  return aircraft.tankRatios.map(() => Math.round(share * 10) / 10);
}
