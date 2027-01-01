/**
 * The profile a plan is flown with, in the planner's order of trust: the pilot's own for the
 * type, else the built-in one, else what the pilot's flights measured once every stage is
 * measured; each with the pilot's fuel policy. Undefined when the type has none: fuel is
 * never planned on a guess.
 */
import type { RangeRingCategory } from '@/types/layers';
import type { Pounds } from '@/types/units';
import type { BuiltinProfile } from './builtin';
import { type PlanningPolicy, fuelTypeOfClass, withPlanningPolicy } from './planAircraft';
import { type MeasuredType, measuredProfile } from './recorded';
import type { AircraftPerformance } from './types';

export interface PlanningProfileInput {
  pilotProfile: AircraftPerformance | undefined;
  builtin: BuiltinProfile | undefined;
  measured: MeasuredType | null;
  cls: RangeRingCategory;
  policy: PlanningPolicy;
  /** The tanks of the aircraft X-Plane loads, when known. */
  usableFuelLbs: Pounds | null;
}

export function planningProfile(input: PlanningProfileInput): AircraftPerformance | undefined {
  const { pilotProfile, builtin, measured, cls, policy, usableFuelLbs } = input;
  // The pilot's figures are theirs, tanks included when they gave them.
  if (pilotProfile) {
    return withPlanningPolicy(
      pilotProfile,
      null,
      policy,
      pilotProfile.usableFuelLbs > 0 ? null : usableFuelLbs
    );
  }
  if (builtin) {
    return withPlanningPolicy(
      builtin.profile,
      builtin.idleFuelFlowLbsPerHour,
      policy,
      usableFuelLbs
    );
  }
  // Measured on the pilot's flights, taxi fuel included.
  if (measured && measured.missing.length === 0) {
    return withPlanningPolicy(
      measuredProfile(measured, fuelTypeOfClass(cls)),
      null,
      policy,
      usableFuelLbs
    );
  }
  return undefined;
}
