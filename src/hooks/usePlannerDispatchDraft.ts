import { useMemo } from 'react';
import { usePlanPerformance } from '@/hooks/usePlanPerformance';
import { planForRoute } from '@/lib/flightplan/builder/procedures';
import { type DispatchDraft, draftFromRequest } from '@/lib/simbrief/dispatchDraft';
import { generateRequestForPlan } from '@/lib/simbrief/generate';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';

/**
 * The planner's plan as a filled-in SimBrief dispatch form: airports, runways, the route with
 * its procedures named, cruise level, alternate, takeoff time and the plan's aircraft type.
 * Null while the planner has no resolved route.
 */
export function usePlannerDispatchDraft(): DispatchDraft | null {
  const { aircraft } = usePlanPerformance();
  const ready = usePlanBuilderStore((s) => s.status === 'ready');
  const result = usePlanBuilderStore((s) => s.result);
  const procedures = usePlanBuilderStore((s) => s.procedures);
  const alternate = usePlanBuilderStore((s) => s.alternate);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const takeoffTimeMs = usePlanBuilderStore((s) => s.takeoffTimeMs);
  const aircraftIcao = aircraft?.icao ?? '';

  return useMemo(() => {
    if (!ready || !result) return null;
    return draftFromRequest(
      generateRequestForPlan(planForRoute(result.plan, procedures), {
        // The form looks the type up in SimBrief's own list.
        aircraftType: aircraftIcao,
        cruiseAltitudeFt,
        alternate: alternate?.icao,
        takeoffTimeMs,
        units: 'lbs',
      })
    );
  }, [ready, result, procedures, aircraftIcao, cruiseAltitudeFt, alternate, takeoffTimeMs]);
}
