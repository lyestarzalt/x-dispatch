import { findAirport } from '@/lib/airports/xplaneCode';
import { draftFromOfp } from '@/lib/simbrief/planDraft';
import logger from '@/lib/utils/loggerRenderer';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import type { SimBriefOFP } from '@/types/simbrief';

/**
 * Opens a SimBrief plan in the planner to edit its route. The planner looks up the SID and
 * STAR SimBrief filed and draws the result in place of the SimBrief plan once it resolves.
 * False when the OFP has no airport positions.
 */
export function editOfpInPlanner(
  ofp: SimBriefOFP,
  airports: { icao: string; name: string }[]
): boolean {
  const draft = draftFromOfp(ofp, (icao) => findAirport(airports, icao)?.name);
  if (!draft) {
    logger.flight.warn('SimBrief plan has no airport positions; cannot open it in the planner');
    return false;
  }
  usePlanBuilderStore.getState().loadFiledPlan(draft);
  return true;
}
