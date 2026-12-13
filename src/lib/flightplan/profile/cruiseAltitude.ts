import type { EnrichedFlightPlan } from '@/types/fms';
import type { Feet } from '@/types/units';

/** The cruise level for a plan: the stored one, else the highest enroute altitude it carries. */
export function cruiseAltitudeFor(plan: EnrichedFlightPlan, stored: number | null): Feet | null {
  if (stored && stored > 0) return stored as Feet;
  let max = 0;
  for (const wp of plan.waypoints) {
    if (wp.via === 'ADEP' || wp.via === 'ADES') continue;
    if (wp.altitude > max) max = wp.altitude;
  }
  return (max > 0 ? max : null) as Feet | null;
}
