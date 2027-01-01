import { findAirport } from '@/lib/airports/xplaneCode';
import { parseFMSFile } from '@/lib/parsers/fms';
import logger from '@/lib/utils/loggerRenderer';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { draftFromFms } from './builder/fmsDraft';

/**
 * Opens an X-Plane .fms file in the planner. The file names its SID, STAR and approach and
 * lists the enroute fixes; the planner looks the procedures up, walks the airways and draws
 * the whole plan, as it does for a typed route. False when the file cannot be read.
 */
export function importFmsFile(
  content: string,
  airports: { icao: string; aptId?: string; name: string }[]
): boolean {
  const parsed = parseFMSFile(content);
  if (!parsed.success || !parsed.data) {
    logger.flight.warn('FMS file rejected:', parsed.error);
    return false;
  }
  const draft = draftFromFms(parsed.data, (icao) => findAirport(airports, icao)?.name);
  if (!draft) {
    logger.flight.warn('FMS file has no departure or arrival airport row');
    return false;
  }
  // A file saved before the app showed X-Plane's codes names an airport by its
  // apt.dat header ID, which X-Plane's FMS refuses: the plan carries the code.
  for (const end of [draft.departure, draft.arrival]) {
    end.icao = findAirport(airports, end.icao)?.icao ?? end.icao;
  }
  usePlanBuilderStore.getState().loadFiledPlan(draft);
  return true;
}
