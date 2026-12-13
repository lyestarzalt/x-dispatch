import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/stores/appStore';
import type { ParsedAirport } from '@/types/apt';
import type { StartPosition } from '@/types/position';
import { prepareFlyAgain } from './flyAgain';

const FAST = { airportLoadMs: 300, runwaySelectMs: 300 };
const EGLL = { id: 'EGLL' } as ParsedAirport;

const runwayStart = (name: string, extra: Partial<StartPosition> = {}): StartPosition => ({
  type: 'runway',
  name,
  airport: 'EGLL',
  latitude: 51.47,
  longitude: -0.45,
  heading: 270,
  index: 0,
  ...extra,
});

/** Stands in for the map: answers the app's pending requests the way its hooks do. */
function mapAnswers(opts: { loadsAirport?: boolean; runways?: string[] }): () => void {
  return useAppStore.subscribe((s) => {
    if (s.pendingAirportSelectionIcao && opts.loadsAirport) {
      const icao = s.pendingAirportSelectionIcao;
      s.clearPendingAirportSelection();
      s.selectAirport(icao, { id: icao } as ParsedAirport);
    }
    if (s.pendingStartRunway) {
      const { runway } = s.pendingStartRunway;
      s.clearPendingStartRunway();
      if (opts.runways?.includes(runway)) s.setStartPosition(runwayStart(runway));
    }
  });
}

describe('prepareFlyAgain', () => {
  let stop: () => void = () => {};

  beforeEach(() => {
    const s = useAppStore.getState();
    s.clearAirport();
    s.setShowLaunchDialog(false);
  });
  afterEach(() => stop());

  it('opens the airport, takes the runway on final and shows the Launch dialog', async () => {
    stop = mapAnswers({ loadsAirport: true, runways: ['27L'] });
    expect(await prepareFlyAgain('EGLL', '27L', FAST)).toBe('ready');
    const s = useAppStore.getState();
    expect(s.selectedICAO).toBe('EGLL');
    expect(s.startPosition).toMatchObject({ name: '27L', approachDistanceNm: 3.5 });
    expect(s.showLaunchDialog).toBe(true);
  });

  it('keeps a runway that is already the start, and the final distance the pilot set', async () => {
    useAppStore.getState().selectAirport('EGLL', EGLL);
    useAppStore.getState().setStartPosition(runwayStart('27L', { approachDistanceNm: 8 }));
    stop = mapAnswers({});
    expect(await prepareFlyAgain('EGLL', '27L', FAST)).toBe('ready');
    const s = useAppStore.getState();
    expect(s.pendingStartRunway).toBeNull();
    expect(s.startPosition).toMatchObject({ name: '27L', approachDistanceNm: 8 });
  });

  it('turns a glider tow start into a start on final', async () => {
    useAppStore.getState().selectAirport('EGLL', EGLL);
    useAppStore.getState().setStartPosition(runwayStart('27L', { towType: 'winch' }));
    expect(await prepareFlyAgain('EGLL', '27L', FAST)).toBe('ready');
    const sp = useAppStore.getState().startPosition!;
    expect(sp.towType).toBeUndefined();
    expect(sp.approachDistanceNm).toBe(3.5);
  });

  it('stops without the Launch dialog when the airport never loads', async () => {
    stop = mapAnswers({ loadsAirport: false });
    expect(await prepareFlyAgain('EGLL', '27L', FAST)).toBe('airport_not_loaded');
    expect(useAppStore.getState().showLaunchDialog).toBe(false);
  });

  it('stops without the Launch dialog when the airport has no such runway', async () => {
    stop = mapAnswers({ loadsAirport: true, runways: ['09R'] });
    expect(await prepareFlyAgain('EGLL', '27L', FAST)).toBe('runway_not_found');
    expect(useAppStore.getState().showLaunchDialog).toBe(false);
  });
});
