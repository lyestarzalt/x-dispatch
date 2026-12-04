import { useCallback, useEffect, useRef } from 'react';
import { usePageHide } from '@/hooks/usePageHide';
import { type PlanVisit, planVisitSummary } from '@/lib/analytics/planVisit';
import { planningClass } from '@/lib/flightplan/builder/planningClass';
import { trackEvent } from '@/queries';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { usePlaneStore } from '@/stores/planeStore';

export type MarkVisit = (update: Partial<PlanVisit>) => void;

/**
 * One visit to the planner, reported as flight_plan_closed when it closes. The planner is often
 * still open when the app quits; that visit counts too.
 */
export function usePlanVisit(isOpen: boolean): MarkVisit {
  const visitRef = useRef<PlanVisit | null>(null);
  const markVisit = useCallback<MarkVisit>((update) => {
    if (visitRef.current) Object.assign(visitRef.current, update);
  }, []);
  const reportVisit = useCallback(() => {
    const visit = visitRef.current;
    visitRef.current = null;
    if (!visit) return;
    const plan = usePlanBuilderStore.getState();
    const planClass =
      plan.aircraftClass ?? planningClass(usePlaneStore.getState().state?.aircraftCategory);
    trackEvent('flight_plan_closed', planVisitSummary(plan, visit, planClass, performance.now()));
  }, []);
  useEffect(() => {
    if (isOpen) {
      visitRef.current = {
        openedAt: performance.now(),
        route: usePlanBuilderStore.getState().routeText.trim() ? 'restored' : null,
        randomArrival: null,
        saved: false,
        startSet: false,
      };
      return;
    }
    reportVisit();
  }, [isOpen, reportVisit]);
  usePageHide(reportVisit);
  return markVisit;
}
