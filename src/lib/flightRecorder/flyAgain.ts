import { sleep } from '@/lib/utils/async';
import { useAppStore } from '@/stores/appStore';
import { DEFAULT_APPROACH_DISTANCE_NM } from '@/types/position';
import type { Milliseconds } from '@/types/units';

export type FlyAgainResult = 'ready' | 'airport_not_loaded' | 'runway_not_found';

interface FlyAgainTimeouts {
  /** Reading an airport's apt.dat and drawing it. */
  airportLoadMs: Milliseconds;
  /** The map taking a runway end as the start. */
  runwaySelectMs: Milliseconds;
}

const TIMEOUTS: FlyAgainTimeouts = { airportLoadMs: 20_000, runwaySelectMs: 5_000 };
const POLL_MS = 100;

async function waitFor(check: () => boolean, timeoutMs: Milliseconds): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await sleep(POLL_MS);
  }
  return true;
}

const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * Sets up the landing again: opens the airport, takes the runway end as the
 * start on final approach, and shows the Launch dialog, where the pilot checks
 * the aircraft and launches. Nothing is launched here. The steps are the app's
 * own requests (`requestSelectAirport`, `requestStartRunway`), the ones a link
 * or an assistant uses.
 */
export async function prepareFlyAgain(
  icao: string,
  runway: string,
  timeouts: FlyAgainTimeouts = TIMEOUTS
): Promise<FlyAgainResult> {
  const app = () => useAppStore.getState();

  const airportOpen = () => {
    const s = app();
    return s.selectedICAO !== null && same(s.selectedICAO, icao) && s.selectedAirportData !== null;
  };
  if (!airportOpen()) {
    app().requestSelectAirport(icao);
    if (!(await waitFor(airportOpen, timeouts.airportLoadMs))) return 'airport_not_loaded';
  }

  const runwayTaken = () => {
    const sp = app().startPosition;
    return (
      sp?.type === 'runway' && !sp.isHelipad && same(sp.airport, icao) && same(sp.name, runway)
    );
  };
  // Asking for the end that is already the start would clear it.
  if (!runwayTaken()) {
    app().requestStartRunway(icao, runway);
    if (!(await waitFor(runwayTaken, timeouts.runwaySelectMs))) return 'runway_not_found';
  }

  const start = app().startPosition!;
  app().setStartPosition({
    ...start,
    approachDistanceNm: start.approachDistanceNm ?? DEFAULT_APPROACH_DISTANCE_NM,
    towType: undefined,
  });
  app().setShowLaunchDialog(true);
  return 'ready';
}
