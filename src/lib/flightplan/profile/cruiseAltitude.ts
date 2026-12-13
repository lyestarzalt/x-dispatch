import type { EnrichedFlightPlan } from '@/types/fms';
import type { Feet } from '@/types/units';

/**
 * The cruise level for a plan: the stored one, else the highest enroute altitude it carries.
 * A plan with step climbs starts its cruise at the level of the fix the first step leaves
 * from; the levels after it are the steps', not the cruise.
 */
export function cruiseAltitudeFor(plan: EnrichedFlightPlan, stored: number | null): Feet | null {
  if (stored && stored > 0) return stored as Feet;
  const firstStep = plan.stepClimbs?.[0];
  const before = firstStep ? plan.waypoints[firstStep.waypointIndex]?.altitude : undefined;
  if (before && before > 0) return before as Feet;
  let max = 0;
  for (const wp of plan.waypoints) {
    if (wp.via === 'ADEP' || wp.via === 'ADES') continue;
    if (wp.altitude > max) max = wp.altitude;
  }
  return (max > 0 ? max : null) as Feet | null;
}
