import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import type { EnrichedFlightPlan } from '@/types/fms';
import { useFlightPlanStore } from './flightPlanStore';
import {
  MAX_PREVIOUS_PLANS,
  migratePlanBuilderState,
  routerOwnsRoute,
  usePlanBuilderStore,
  withPreviousPlan,
} from './planBuilderStore';

// electron-log's renderer transport waits for the main process, which a node test never has.
vi.mock('@/lib/utils/loggerRenderer', () => {
  const scope = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: new Proxy({}, { get: () => scope }) };
});

const LFMC = { icao: 'LFMC', name: 'Le Luc Le Cannet', latitude: 43.38, longitude: 6.39 };
const LFLN = { icao: 'LFLN', name: 'Saint Yan', latitude: 46.41, longitude: 4.01 };

/** A builder that has drawn its plan on the map. */
function drawnPlan() {
  usePlanBuilderStore.setState({
    departure: LFMC as PlanEndpoint,
    arrival: LFLN as PlanEndpoint,
    routeText: 'XATEL UY30 MTL',
    cruiseAltitudeFt: 5000,
    status: 'ready',
    result: {} as never,
  });
  useFlightPlanStore.setState({
    fmsData: { waypoints: [] } as unknown as EnrichedFlightPlan,
    fileName: 'LFMC-LFLN',
    showFlightPlanBar: true,
  });
}

beforeEach(() => {
  usePlanBuilderStore.getState().reset();
  useFlightPlanStore.getState().clearFlightPlan();
});

describe('planBuilderStore — starting over', () => {
  it('reset empties the planner and removes its plan from the map', () => {
    drawnPlan();
    usePlanBuilderStore.getState().reset();

    const builder = usePlanBuilderStore.getState();
    expect(builder.departure).toBeNull();
    expect(builder.arrival).toBeNull();
    expect(builder.routeText).toBe('');
    expect(builder.cruiseAltitudeFt).toBeNull();
    expect(useFlightPlanStore.getState().fmsData).toBeNull();
  });

  it('keeps Undo through a partial route and expires it once both endpoints are selected', () => {
    drawnPlan();
    const state = usePlanBuilderStore.getState();
    const previous = state.reset();
    state.setArrival(LFMC);
    expect(usePlanBuilderStore.getState().undoDraft).toEqual(previous);
    state.setDeparture(LFLN);
    state.setArrival(null);
    expect(usePlanBuilderStore.getState().undoDraft).toBeNull();
  });

  it('reset hands back the draft so the user can undo it', () => {
    drawnPlan();
    usePlanBuilderStore.setState({ alternate: LFMC as PlanEndpoint, aircraftClass: 'prop' });
    const previous = usePlanBuilderStore.getState().reset();
    usePlanBuilderStore.getState().restoreDraft(previous);

    const builder = usePlanBuilderStore.getState();
    expect(builder.departure?.icao).toBe('LFMC');
    expect(builder.arrival?.icao).toBe('LFLN');
    expect(builder.alternate?.icao).toBe('LFMC');
    expect(builder.routeText).toBe('XATEL UY30 MTL');
    expect(builder.cruiseAltitudeFt).toBe(5000);
    expect(builder.aircraftClass).toBe('prop');
    expect(builder.status).toBe('idle');
  });

  it('clearing an airport removes the drawn plan', () => {
    drawnPlan();
    usePlanBuilderStore.getState().setDeparture(null);

    expect(usePlanBuilderStore.getState().departure).toBeNull();
    expect(usePlanBuilderStore.getState().arrival?.icao).toBe('LFLN');
    expect(useFlightPlanStore.getState().fmsData).toBeNull();
  });

  it('clearing an airport leaves a plan the planner did not draw', () => {
    useFlightPlanStore.setState({
      fmsData: { waypoints: [] } as unknown as EnrichedFlightPlan,
      fileName: 'simbrief.fms',
    });
    usePlanBuilderStore.setState({ arrival: LFLN as PlanEndpoint });
    usePlanBuilderStore.getState().setArrival(null);

    expect(useFlightPlanStore.getState().fmsData).not.toBeNull();
  });
});

describe('planBuilderStore — auto route via a chosen NAT track', () => {
  it('sends the chosen track with the request and keeps the returned route', async () => {
    const autoRoute = vi.fn().mockResolvedValue({ routeText: 'MALOT NATA 5250N', distanceNm: 1 });
    vi.stubGlobal('window', { flightPlanAPI: { autoRoute } });
    usePlanBuilderStore.setState({
      departure: { icao: 'EIDW', latitude: 53.4, longitude: -6.3 } as PlanEndpoint,
      arrival: { icao: 'KJFK', latitude: 40.6, longitude: -73.8 } as PlanEndpoint,
    });
    const ok = await usePlanBuilderStore.getState().autoRoute(undefined, 'NATA');
    expect(ok).toBe(true);
    expect(autoRoute).toHaveBeenCalledWith(expect.objectContaining({ track: 'NATA' }));
    expect(usePlanBuilderStore.getState().routeText).toBe('MALOT NATA 5250N');
    // The dialog re-routes on a cruise change only while the route is still the router's.
    expect(usePlanBuilderStore.getState().autoRoutedText).toBe('MALOT NATA 5250N');
    usePlanBuilderStore.getState().setRouteText('MALOT NATA 5250N DCT XYZ');
    expect(usePlanBuilderStore.getState().autoRoutedText).toBe('MALOT NATA 5250N');
    vi.unstubAllGlobals();
  });
});

const choice = (name: string) => ({ name, transition: null });

describe('planBuilderStore — swapping ends', () => {
  it('starts the return leg over: route, cruise, alternate and procedures are re-suggested', () => {
    usePlanBuilderStore.setState({
      departure: { ...LFMC, runway: '13', sid: choice('LUC1A') } as PlanEndpoint,
      arrival: {
        ...LFLN,
        runway: '15',
        star: choice('YAN2B'),
        approach: choice('I15'),
      } as PlanEndpoint,
      alternate: LFMC as PlanEndpoint,
      routeText: 'XATEL UY30 MTL',
      cruiseAltitudeFt: 35000,
      status: 'ready',
      result: {} as never,
      procedures: { sid: {} as never },
      savedPath: '/tmp/LFMC-LFLN.fms',
    });
    usePlanBuilderStore.getState().swapEndpoints();
    const state = usePlanBuilderStore.getState();
    expect(state.departure).toMatchObject({ icao: 'LFLN', runway: '15' });
    expect(state.departure?.sid).toBeUndefined();
    expect(state.departure?.star).toBeUndefined();
    expect(state.arrival).toMatchObject({ icao: 'LFMC', runway: '13' });
    expect(state.arrival?.sid).toBeUndefined();
    expect(state.arrival?.approach).toBeUndefined();
    expect(state.routeText).toBe('');
    expect(state.cruiseAltitudeFt).toBeNull();
    expect(state.alternate).toBeNull();
    expect(state.result).toBeNull();
    expect(state.procedures).toEqual({});
    expect(state.savedPath).toBeNull();
  });

  it('swaps a single endpoint without inventing the other', () => {
    usePlanBuilderStore.setState({ departure: LFMC as PlanEndpoint, arrival: null });
    usePlanBuilderStore.getState().swapEndpoints();
    expect(usePlanBuilderStore.getState().departure).toBeNull();
    expect(usePlanBuilderStore.getState().arrival?.icao).toBe('LFMC');
  });
});

describe('planBuilderStore — resolving router output', () => {
  it('resolves the routed text straight away and not again for the same draft', async () => {
    const autoRoute = vi.fn().mockResolvedValue({ routeText: 'MALOT NATA 5250N', distanceNm: 1 });
    const resolveRoute = vi
      .fn()
      .mockResolvedValue({ plan: { waypoints: [] }, tokens: [], distanceNm: 1, enriched: {} });
    vi.stubGlobal('window', { flightPlanAPI: { autoRoute, resolveRoute } });
    usePlanBuilderStore.setState({
      departure: { icao: 'EIDW', latitude: 53.4, longitude: -6.3 } as PlanEndpoint,
      arrival: { icao: 'KJFK', latitude: 40.6, longitude: -73.8 } as PlanEndpoint,
    });
    await usePlanBuilderStore.getState().autoRoute();
    expect(resolveRoute).toHaveBeenCalledTimes(1);
    expect(resolveRoute.mock.calls[0]![0]).toMatchObject({ routeText: 'MALOT NATA 5250N' });
    expect(usePlanBuilderStore.getState().status).toBe('ready');
    // The dialog's debounced resolve follows; the draft has not changed, so nothing is sent.
    await usePlanBuilderStore.getState().resolve();
    expect(resolveRoute).toHaveBeenCalledTimes(1);
    // An edit is a new draft and resolves again.
    usePlanBuilderStore.getState().setRouteText('MALOT NATB 5250N');
    await usePlanBuilderStore.getState().resolve();
    expect(resolveRoute).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe('planBuilderStore — adjust cruise altitude', () => {
  it('moves the cruise into the airway band on the hemispheric level', () => {
    usePlanBuilderStore.setState({
      departure: LFMC as PlanEndpoint,
      arrival: LFLN as PlanEndpoint,
      cruiseAltitudeFt: 18000,
      status: 'ready',
      savedPath: '/tmp/LFMCLFLN.fms',
      result: { levels: { minFt: 24500, maxFt: 46000 } } as never,
    });
    usePlanBuilderStore.getState().adjustCruiseAltitude();
    // Le Luc to Saint Yan heads north-west: even thousands.
    expect(usePlanBuilderStore.getState().cruiseAltitudeFt).toBe(26000);
    expect(usePlanBuilderStore.getState().savedPath).toBeNull();
  });

  it('does nothing without a resolved route', () => {
    usePlanBuilderStore.setState({ cruiseAltitudeFt: 18000, result: null });
    usePlanBuilderStore.getState().adjustCruiseAltitude();
    expect(usePlanBuilderStore.getState().cruiseAltitudeFt).toBe(18000);
  });
});

describe('planBuilderStore — Explore flyout', () => {
  it('shows the plan again when the planner is opened over the SimBrief pane', () => {
    usePlanBuilderStore.getState().open();
    usePlanBuilderStore.getState().setSimbriefPane(true);
    usePlanBuilderStore.getState().open();
    expect(usePlanBuilderStore.getState().simbriefPane).toBe(false);
  });

  it('shows Explore in place of the SimBrief pane', () => {
    usePlanBuilderStore.getState().open();
    usePlanBuilderStore.getState().setSimbriefPane(true);
    usePlanBuilderStore.getState().openExplore('routes');
    expect(usePlanBuilderStore.getState().simbriefPane).toBe(false);
    expect(usePlanBuilderStore.getState().explore).toBe('routes');
  });

  it('openExplore opens the planner with that tab showing', () => {
    usePlanBuilderStore.getState().openExplore('routes');

    const builder = usePlanBuilderStore.getState();
    expect(builder.isOpen).toBe(true);
    expect(builder.explore).toBe('routes');
  });

  it('closing the planner puts the flyout away too', () => {
    usePlanBuilderStore.getState().openExplore('weather');
    usePlanBuilderStore.getState().close();

    expect(usePlanBuilderStore.getState().explore).toBeNull();
  });

  it('setExplore(null) keeps the planner open', () => {
    usePlanBuilderStore.getState().openExplore('random');
    usePlanBuilderStore.getState().setExplore(null);

    const builder = usePlanBuilderStore.getState();
    expect(builder.isOpen).toBe(true);
    expect(builder.explore).toBeNull();
  });
});

describe('planBuilderStore — whose route it is', () => {
  it('the router owns the route it wrote', () => {
    expect(routerOwnsRoute({ routeText: 'XATEL UY30 MTL', autoRoutedText: 'XATEL UY30 MTL' })).toBe(
      true
    );
  });

  it('a route the pilot typed or edited is theirs, so a class change keeps it', () => {
    expect(routerOwnsRoute({ routeText: 'BX LGM TFN', autoRoutedText: null })).toBe(false);
    expect(
      routerOwnsRoute({ routeText: 'XATEL UY30 MTL DCT', autoRoutedText: 'XATEL UY30 MTL' })
    ).toBe(false);
  });

  it('an empty field is nobody’s route', () => {
    expect(routerOwnsRoute({ routeText: '', autoRoutedText: '' })).toBe(false);
  });
});

describe('planBuilderStore — loading an .fms file', () => {
  const draft = {
    departure: { ...LFMC, runway: '13' },
    arrival: { ...LFLN, runway: '15' },
    routeText: 'XATEL UY30 MTL',
    cruiseAltitudeFt: 31000,
    filed: { sid: { name: 'LUC1A', transition: 'XATEL' }, star: { name: 'YAN2B' } },
  };

  it('opens the planner on the file: ends, runways, route, cruise and the filed procedures', () => {
    usePlanBuilderStore.getState().loadFiledPlan(draft);
    const state = usePlanBuilderStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.departure).toMatchObject({ icao: 'LFMC', runway: '13' });
    expect(state.arrival).toMatchObject({ icao: 'LFLN', runway: '15' });
    expect(state.routeText).toBe('XATEL UY30 MTL');
    expect(state.cruiseAltitudeFt).toBe(31000);
    expect(state.filedProcedures).toEqual(draft.filed);
    expect(state.result).toBeNull();
    expect(state.routeNotes).toEqual([]);
    expect(state.savedPath).toBeNull();
  });

  it('replaces whatever the planner had drawn before', () => {
    drawnPlan();
    usePlanBuilderStore.setState({
      alternate: LFMC as PlanEndpoint,
      procedures: { sid: {} as never },
    });
    usePlanBuilderStore.getState().loadFiledPlan(draft);
    const state = usePlanBuilderStore.getState();
    expect(useFlightPlanStore.getState().fmsData).toBeNull();
    expect(state.alternate).toBeNull();
    expect(state.procedures).toEqual({});
  });

  it('keeps the alternate a SimBrief plan names', () => {
    usePlanBuilderStore.getState().loadFiledPlan({ ...draft, alternate: LFMC as PlanEndpoint });
    expect(usePlanBuilderStore.getState().alternate).toMatchObject({ icao: 'LFMC' });
  });

  it('forgets the filed procedures once the dialog has taken them', () => {
    usePlanBuilderStore.getState().loadFiledPlan(draft);
    usePlanBuilderStore.getState().setFiledProcedures(null);
    expect(usePlanBuilderStore.getState().filedProcedures).toBeNull();
  });
});

describe('planBuilderStore — panel size', () => {
  it('opens at full size every time, and forgets a half or rail size on close', () => {
    const store = usePlanBuilderStore.getState();
    store.open();
    store.setPanel('rail');
    expect(usePlanBuilderStore.getState().panel).toBe('rail');
    store.open();
    expect(usePlanBuilderStore.getState().panel).toBe('full');
    store.setPanel('half');
    store.close();
    expect(usePlanBuilderStore.getState()).toMatchObject({ isOpen: false, panel: 'full' });
    store.setPanel('rail');
    store.openExplore('random');
    expect(usePlanBuilderStore.getState().panel).toBe('full');
  });
});

describe('planBuilderStore — start at departure', () => {
  it('keeps the planner open in its compact view', () => {
    const store = usePlanBuilderStore.getState();
    store.open();
    store.setDeparture({
      icao: 'DAAG',
      name: 'Houari Boumediene',
      latitude: 36.69,
      longitude: 3.21,
    } as PlanEndpoint);
    store.startAtDeparture();
    expect(usePlanBuilderStore.getState()).toMatchObject({
      isOpen: true,
      panel: 'half',
      explore: null,
    });
  });
});

describe('planBuilderStore — persisted filter', () => {
  it('gives a v2 draft the default stand filter', () => {
    const migrated = migratePlanBuilderState(
      { routeText: 'SUGOL', cruiseAltitudeFt: 35000 },
      2
    ) as Record<string, unknown>;
    expect(migrated.exploreMinStand).toBe('any');
    expect(migrated.routeText).toBe('SUGOL');
  });

  it('cascades from v1 through the later steps', () => {
    const migrated = migratePlanBuilderState({}, 1) as Record<string, unknown>;
    expect(migrated.exploreMinStand).toBe('any');
    expect(migrated.planAircraft).toBeNull();
    expect(migrated.takeoffTimeMs).toBeNull();
  });

  it('carries a version 7 draft into version 8 as it is, the custom final at its defaults', () => {
    const arrival = { icao: 'EGLL', latitude: 51.4775, longitude: -0.4614, runway: '27L' };
    const migrated = migratePlanBuilderState(
      { arrival, routeText: 'LAM', takeoffTimeMs: null },
      7
    ) as Record<string, unknown>;
    expect(migrated.arrival).toEqual(arrival);
    expect(migrated.routeText).toBe('LAM');
  });

  it('gives a v6 draft no takeoff time and keeps the rest', () => {
    const migrated = migratePlanBuilderState(
      { routeText: 'SUGOL/N0450F360', cruiseAltitudeFt: 34000 },
      6
    ) as Record<string, unknown>;
    expect(migrated.takeoffTimeMs).toBeNull();
    expect(migrated.routeText).toBe('SUGOL/N0450F360');
    expect(migrated.cruiseAltitudeFt).toBe(34000);
  });

  it('gives a v4 draft no picked aircraft, drops its old class pick and keeps the rest', () => {
    const migrated = migratePlanBuilderState(
      { routeText: 'SUGOL', aircraftClass: 'prop', previousPlans: [] },
      4
    ) as Record<string, unknown>;
    expect(migrated.planAircraft).toBeNull();
    // The old class toggle has no control left, so its pick would override the aircraft
    // the planner follows.
    expect(migrated.aircraftClass).toBeNull();
    expect(migrated.routeText).toBe('SUGOL');
  });

  it('sets the class with the picked aircraft and clears both together', () => {
    const { setPlanAircraft } = usePlanBuilderStore.getState();
    setPlanAircraft({ icao: 'C172', name: 'Cessna 172 SP', usableFuelLbs: 318, cls: 'prop' });
    expect(usePlanBuilderStore.getState().aircraftClass).toBe('prop');
    expect(usePlanBuilderStore.getState().planAircraft?.icao).toBe('C172');
    setPlanAircraft(null);
    expect(usePlanBuilderStore.getState().aircraftClass).toBeNull();
    expect(usePlanBuilderStore.getState().planAircraft).toBeNull();
  });

  it('holds the chosen filter', () => {
    usePlanBuilderStore.getState().setExploreMinStand('D');
    expect(usePlanBuilderStore.getState().exploreMinStand).toBe('D');
    usePlanBuilderStore.getState().setExploreMinStand('any');
  });
});

// A plan cleared from the strip or replaced in the planner used to be gone for good
// (GitHub #407). The last ten are kept, whole, so any of them can be brought back.
describe('previous plans', () => {
  const draft = (routeText: string, over: Record<string, unknown> = {}) => ({
    departure: LFMC as PlanEndpoint,
    arrival: LFLN as PlanEndpoint,
    alternate: null,
    routeText,
    cruiseAltitudeFt: 9000,
    aircraftClass: null,
    ...over,
  });

  it('puts the newest plan first and keeps what the pilot typed', () => {
    const list = withPreviousPlan(withPreviousPlan([], draft('MTL'), 1), draft('MTL DCT ROMAM'), 2);
    expect(list.map((p) => [p.routeText, p.savedAt])).toEqual([
      ['MTL DCT ROMAM', 2],
      ['MTL', 1],
    ]);
  });

  it('keeps one copy of the same plan, moved to the top', () => {
    let list = withPreviousPlan([], draft('MTL'), 1);
    list = withPreviousPlan(list, draft('ROMAM'), 2);
    list = withPreviousPlan(list, draft('MTL'), 3);
    expect(list.map((p) => [p.routeText, p.savedAt])).toEqual([
      ['MTL', 3],
      ['ROMAM', 2],
    ]);
  });

  it('tells two plans apart by runway and procedure, not only by route', () => {
    const viaSid = draft('MTL', { departure: { ...LFMC, runway: '13', sid: { name: 'MTL5K' } } });
    expect(withPreviousPlan(withPreviousPlan([], draft('MTL'), 1), viaSid, 2)).toHaveLength(2);
  });

  it('drops the oldest past the limit, and ignores a plan missing an airport', () => {
    let list = withPreviousPlan([], draft('X', { arrival: null }), 0);
    expect(list).toEqual([]);
    for (let i = 0; i < MAX_PREVIOUS_PLANS + 3; i++)
      list = withPreviousPlan(list, draft(`R${i}`), i);
    expect(list).toHaveLength(MAX_PREVIOUS_PLANS);
    expect(list[0]?.routeText).toBe(`R${MAX_PREVIOUS_PLANS + 2}`);
  });

  it('remembers the plan that New plan, a swap or another airport replaces', () => {
    usePlanBuilderStore.setState({ ...draft('MTL'), previousPlans: [] });
    usePlanBuilderStore.getState().reset();
    expect(usePlanBuilderStore.getState().previousPlans.map((p) => p.routeText)).toEqual(['MTL']);

    usePlanBuilderStore.setState({ ...draft('ROMAM') });
    usePlanBuilderStore.getState().swapEndpoints();
    usePlanBuilderStore.setState({ routeText: 'BACK' });
    usePlanBuilderStore.getState().setArrival({ ...LFMC, icao: 'LFML' } as PlanEndpoint);
    expect(usePlanBuilderStore.getState().previousPlans.map((p) => p.routeText)).toEqual([
      'BACK',
      'ROMAM',
      'MTL',
    ]);
  });

  it('brings one back whole, and keeps the plan it replaces', () => {
    usePlanBuilderStore.setState({ ...draft('NOW'), previousPlans: [] });
    usePlanBuilderStore.setState({
      previousPlans: withPreviousPlan([], draft('BEFORE', { cruiseAltitudeFt: 12000 }), 5),
    });
    usePlanBuilderStore.getState().restorePreviousPlan(5);
    const state = usePlanBuilderStore.getState();
    expect([state.routeText, state.cruiseAltitudeFt, state.isOpen]).toEqual([
      'BEFORE',
      12000,
      true,
    ]);
    expect(state.previousPlans.map((p) => p.routeText)).toEqual(['NOW']);
  });

  it('removes one from the list', () => {
    usePlanBuilderStore.setState({ previousPlans: withPreviousPlan([], draft('MTL'), 7) });
    usePlanBuilderStore.getState().removePreviousPlan(7);
    expect(usePlanBuilderStore.getState().previousPlans).toEqual([]);
  });

  it('v6 drops an approach saved for another runway, in the draft and the previous plans', () => {
    // The draft a pilot was left with: LFPG runway 27R, STAR DJL9X, approach ILS 08L.
    const lfpg = (runway: string, approach: string) => ({
      icao: 'LFPG',
      runway,
      star: { name: 'DJL9X', transition: null },
      approach: { name: approach, transition: 'OKI1E' },
    });
    const migrated = migratePlanBuilderState(
      {
        arrival: lfpg('27R', 'I08L'),
        previousPlans: [{ arrival: lfpg('27R', 'I08L') }, { arrival: lfpg('08L', 'I08L') }],
      },
      5
    ) as {
      arrival: Record<string, unknown>;
      previousPlans: { arrival: Record<string, unknown> }[];
    };
    expect(migrated.arrival.approach).toBeUndefined();
    expect(migrated.arrival.star).toEqual({ name: 'DJL9X', transition: null });
    expect(migrated.previousPlans[0]!.arrival.approach).toBeUndefined();
    expect(migrated.previousPlans[1]!.arrival.approach).toEqual({
      name: 'I08L',
      transition: 'OKI1E',
    });
    // A circling approach names no runway and stays.
    const circling = migratePlanBuilderState(
      { arrival: { icao: 'LFPG', runway: '27R', approach: { name: 'VDM-A', transition: null } } },
      5
    ) as { arrival: Record<string, unknown> };
    expect(circling.arrival.approach).toEqual({ name: 'VDM-A', transition: null });
  });

  it('starts a v3 save with an empty list and leaves the draft alone', () => {
    const migrated = migratePlanBuilderState({ routeText: 'SUGOL' }, 3) as Record<string, unknown>;
    expect(migrated.previousPlans).toEqual([]);
    expect(migrated.routeText).toBe('SUGOL');
  });
});

describe('planBuilderStore — the AIRAC cycle of a shared link', () => {
  it('stays with the route the link brought', () => {
    const builder = usePlanBuilderStore.getState();
    builder.setRouteText('ARNEM N872 REKKEN');
    builder.setLinkAirac('2611');
    expect(usePlanBuilderStore.getState().linkAirac).toBe('2611');
  });

  it('goes when the route is retyped or the plan is started over', () => {
    usePlanBuilderStore.getState().setLinkAirac('2611');
    usePlanBuilderStore.getState().setRouteText('ARNEM N872 REKKEN L980');
    expect(usePlanBuilderStore.getState().linkAirac).toBeNull();

    usePlanBuilderStore.getState().setLinkAirac('2611');
    usePlanBuilderStore.getState().reset();
    expect(usePlanBuilderStore.getState().linkAirac).toBeNull();
  });
});

describe('planBuilderStore — exporting the plan', () => {
  const resolved = {
    plan: {
      version: 1100,
      departure: { icao: 'EHAM', runway: '36L' },
      arrival: { icao: 'EDDF', runway: '25L' },
      waypoints: [
        { type: 1, id: 'EHAM', via: 'ADEP', altitude: 0, latitude: 52.3, longitude: 4.76 },
        { type: 11, id: 'ARNEM', via: 'DRCT', altitude: 29000, latitude: 51.98, longitude: 5.79 },
        { type: 1, id: 'EDDF', via: 'ADES', altitude: 0, latitude: 50.03, longitude: 8.57 },
      ],
    },
  };

  it('writes the X-Plane file by default and the add-on file for a chosen target', async () => {
    const exportPlan = vi
      .fn()
      .mockResolvedValue({ success: true, path: '/xp/Output/FMS plans/EHAMEDDF.fms' });
    vi.stubGlobal('window', { flightPlanAPI: { exportPlan } });
    usePlanBuilderStore.setState({
      departure: { icao: 'EHAM' } as PlanEndpoint,
      arrival: { icao: 'EDDF' } as PlanEndpoint,
      result: resolved as never,
      procedures: {},
      cruiseAltitudeFt: 29000,
    });
    await usePlanBuilderStore.getState().exportPlan();
    expect(exportPlan).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'xplane', filename: 'EHAMEDDF.fms' })
    );
    expect(usePlanBuilderStore.getState().savedPath).toBe('/xp/Output/FMS plans/EHAMEDDF.fms');

    await usePlanBuilderStore.getState().exportPlan('rotate', 'AMS-FRA');
    expect(exportPlan).toHaveBeenLastCalledWith({
      format: 'rotate',
      filename: 'AMS-FRA.txt',
      content: 'EHAM SID ARNEM STAR EDDF\n',
    });
    vi.unstubAllGlobals();
  });

  it('throws with the reason code when the main process refuses', async () => {
    const exportPlan = vi
      .fn()
      .mockResolvedValue({ success: false, code: 'aircraft_not_found', error: 'gone' });
    vi.stubGlobal('window', { flightPlanAPI: { exportPlan } });
    usePlanBuilderStore.setState({
      departure: { icao: 'EHAM' } as PlanEndpoint,
      arrival: { icao: 'EDDF' } as PlanEndpoint,
      result: resolved as never,
      procedures: {},
    });
    await expect(usePlanBuilderStore.getState().exportPlan()).rejects.toMatchObject({
      code: 'aircraft_not_found',
    });
    vi.unstubAllGlobals();
  });
});
