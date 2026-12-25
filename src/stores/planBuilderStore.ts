/**
 * Plan builder: the draft the user is editing, its resolution against the nav
 * database, and the hand-off to the map and to X-Plane. The draft persists;
 * the resolution and the resolved procedures are recomputed on load.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StandCode } from '@/lib/airports/standIdentity';
import {
  adjustCruiseAltitudeFt,
  cruiseBand,
  planIsEastbound,
  procedureFloorFt,
} from '@/lib/flightplan/builder/cruiseAdjust';
import type { FiledProcedures, FmsDraft } from '@/lib/flightplan/builder/fmsDraft';
import { builtProcedurePaths } from '@/lib/flightplan/builder/legGeometry';
import {
  type ProcedureParts,
  approachRunway,
  choiceKey,
  composePlan,
  enrichedFromPlan,
  procedureEntry,
  procedureExit,
  sidFirstTurn,
  sidInitialClimbNm,
} from '@/lib/flightplan/builder/procedures';
import { tokenizeRoute } from '@/lib/flightplan/builder/routeTokens';
import { locateRouteSteps, routeSteps } from '@/lib/flightplan/builder/stepClimbs';
import type {
  CustomFinal,
  PlanDraft,
  PlanEndpoint,
  PlanExportResult,
  ProcedureChoice,
  RouteJoin,
  RouteResolveResult,
} from '@/lib/flightplan/builder/types';
import { buildExportFile } from '@/lib/flightplan/export/exportFile';
import type { PlanExportFormatId } from '@/lib/flightplan/export/formats';
import type { PlanAircraft } from '@/lib/performance/planAircraft';
import logger from '@/lib/utils/loggerRenderer';
import { isRecord } from '@/lib/utils/typeGuards';
import { useSettingsStore } from '@/stores/settingsStore';
import type { EnrichedFlightPlan, FMSFlightPlan, RunwayEnd } from '@/types/fms';
import type { RangeRingCategory } from '@/types/layers';
import type { NetworkId } from '@/types/networkTraffic';
import type { Milliseconds } from '@/types/units';
import { useAppStore } from './appStore';
import { addStationData, useFlightPlanStore } from './flightPlanStore';

export type PlanBuilderStatus = 'idle' | 'resolving' | 'ready' | 'error';
export type ProcedureKind = 'sid' | 'star' | 'approach';
/** Tabs of the Explore flyout beside the planner. */
export type ExploreTab = 'random' | 'routes' | 'weather' | 'online' | 'logbook';
export type ExploreStandFilter = 'any' | 'aircraft' | StandCode;

/** A token moved out of the route text into a picker, so the planner can say so. */
export interface RouteNote {
  text: string;
  /** `*Missing`: a loaded file named a procedure the airport data does not publish. */
  kind: 'sid' | 'star' | 'sidMissing' | 'starMissing' | 'approachMissing';
}

/** The persisted part of the planner: what an undo of "New plan" brings back. */
type SavedDraft = PlanDraft & { aircraftClass: RangeRingCategory | null };

/** A plan the planner put away, whole, so it can be brought back. */
export type PreviousPlan = SavedDraft & { savedAt: number };

export const MAX_PREVIOUS_PLANS = 10;

/** What makes two plans the same plan: airports, runways, procedures, route and cruise. */
function planKey(plan: SavedDraft): string {
  const end = (e: PlanEndpoint | null | undefined) =>
    e ? [e.icao, e.runway, choiceKey(e.sid), choiceKey(e.star), choiceKey(e.approach)] : null;
  return JSON.stringify([
    end(plan.departure),
    end(plan.arrival),
    plan.alternate?.icao ?? null,
    plan.routeText.trim().toUpperCase(),
    plan.cruiseAltitudeFt,
  ]);
}

/**
 * The list with this plan on top. A plan needs both airports to be worth keeping; the same plan
 * is kept once, and the oldest falls off past the limit.
 */
export function withPreviousPlan(
  list: PreviousPlan[],
  plan: SavedDraft,
  savedAt: number
): PreviousPlan[] {
  if (!plan.departure || !plan.arrival) return list;
  const key = planKey(plan);
  return [{ ...plan, savedAt }, ...list.filter((p) => planKey(p) !== key)].slice(
    0,
    MAX_PREVIOUS_PLANS
  );
}

function draftOf(state: SavedDraft): SavedDraft {
  return {
    departure: state.departure,
    arrival: state.arrival,
    alternate: state.alternate ?? null,
    routeText: state.routeText,
    cruiseAltitudeFt: state.cruiseAltitudeFt,
    aircraftClass: state.aircraftClass,
  };
}

/** A failed export, with the main process's reason code when it gave one. */
export class PlanExportError extends Error {
  constructor(
    message: string,
    readonly code?: PlanExportResult['code']
  ) {
    super(message);
    this.name = 'PlanExportError';
  }
}

export type PlannerPanelSize = 'full' | 'half' | 'rail';

interface PlanBuilderState extends PlanDraft {
  isOpen: boolean;
  /** How much of the map the panel takes: all of its column, the top half, or a slim rail. */
  panel: PlannerPanelSize;
  /** Which Explore tab is showing beside the planner; null when the flyout is closed. */
  explore: ExploreTab | null;
  /** The SimBrief pane is shown in place of the plan: the plan's load, then Create OFP. */
  simbriefPane: boolean;
  setSimbriefPane: (open: boolean) => void;
  status: PlanBuilderStatus;
  result: RouteResolveResult | null;
  /** Resolved copies of the chosen procedures, supplied by the dialog once the airport data loads. */
  procedures: ProcedureParts;
  savedPath: string | null;
  autoRouting: boolean;
  /** The last route the router wrote, to tell the router's route from one the pilot edited. */
  autoRoutedText: string | null;
  /** Procedures moved out of the route text since it was last typed. */
  routeNotes: RouteNote[];
  addRouteNote: (note: RouteNote) => void;
  /** Procedures a loaded .fms file or SimBrief OFP names, until the dialog has matched them against the airport data. */
  filedProcedures: FiledProcedures | null;
  setFiledProcedures: (filed: FiledProcedures | null) => void;
  /** Starts the planner over on a plan filed elsewhere (.fms file, SimBrief OFP); the dialog resolves and draws it from there. */
  loadFiledPlan: (draft: FmsDraft) => void;
  /** The network whose pilot filed the current route text, when it came from one. */
  routeSource: NetworkId | null;
  setRouteSource: (source: NetworkId | null) => void;
  /**
   * The AIRAC cycle a shared link said its route was built on ("2611"). Kept while
   * that route text stands, so the planner can say when the pilot's own cycle differs.
   */
  linkAirac: string | null;
  setLinkAirac: (cycle: string | null) => void;

  open: () => void;
  close: () => void;
  setPanel: (panel: PlannerPanelSize) => void;
  setExplore: (tab: ExploreTab | null) => void;
  /** Open the planner with the Explore flyout on this tab. */
  openExplore: (tab: ExploreTab) => void;
  setDeparture: (endpoint: PlanEndpoint | null) => void;
  setArrival: (endpoint: PlanEndpoint | null) => void;
  setRunway: (
    end: 'departure' | 'arrival',
    runway: string | undefined,
    runwayEnd?: RunwayEnd
  ) => void;
  setProcedureChoice: (kind: ProcedureKind, choice: ProcedureChoice | undefined) => void;
  setResolvedProcedures: (parts: ProcedureParts) => void;
  swapEndpoints: () => void;
  setRouteText: (text: string) => void;
  /**
   * A route edit made on the map: the text changes, the route is resolved at once and the
   * map redrawn, with the planner open or not.
   */
  editRouteOnMap: (text: string) => Promise<void>;
  /**
   * Replaces the route with the same route carrying other step climbs. A route the router
   * wrote stays the router's: only its level changes moved.
   */
  setRouteSteps: (text: string) => void;
  /**
   * The planned takeoff, epoch milliseconds; null takes off now. Kept across restarts, and
   * read through `upcomingTakeoff` so a time that has passed counts as none.
   */
  takeoffTimeMs: Milliseconds | null;
  setTakeoffTime: (ms: Milliseconds | null) => void;
  removeRouteToken: (index: number) => void;
  setCruiseAltitude: (feet: number | null) => void;
  /** Moves the cruise onto the nearest level the airways, procedures and direction allow. */
  adjustCruiseAltitude: () => void;
  /** Re-resolves the current draft; stale responses are dropped. */
  resolve: () => Promise<void>;
  /** Asks the main process for a shortest airway route and puts it in the route field. */
  /** Candidate procedure joins let the router pick the SID and STAR along with the route; a
   * track designator ("NATA") makes it route through that North Atlantic track. */
  autoRoute: (
    joins?: { exits?: RouteJoin[]; entries?: RouteJoin[] },
    track?: string | null
  ) => Promise<boolean>;
  /** Sets the figures of the arrival's custom final; the approach choice is left as it is. */
  setCustomFinal: (final: CustomFinal) => void;
  setAlternate: (endpoint: PlanEndpoint | null) => void;
  /** A track picked on the map, waiting for the dialog to route through it with its procedure
   * joins; null inside means "let the router choose". */
  trackRequest: { track: string | null } | null;
  requestTrack: (track: string | null) => void;
  clearTrackRequest: () => void;
  /** Planning class chosen by hand; null follows the aircraft loaded in X-Plane. */
  aircraftClass: RangeRingCategory | null;
  setAircraftClass: (cls: RangeRingCategory | null) => void;
  /**
   * The aircraft picked in the planner, kept across plans; null follows X-Plane, then Flight
   * setup. Picking one also sets its class.
   */
  planAircraft: PlanAircraft | null;
  setPlanAircraft: (aircraft: PlanAircraft | null) => void;
  /** Explore lists show only airports whose widest stand takes this: a code letter, the connected aircraft, or any. */
  exploreMinStand: ExploreStandFilter;
  setExploreMinStand: (filter: ExploreStandFilter) => void;
  /** Enroute resolution with the chosen procedures stitched in, or null before the first resolve. */
  composed: () => { plan: FMSFlightPlan; enriched: EnrichedFlightPlan } | null;
  /** Pushes the composed plan into the flight plan store so the map draws it. */
  showOnMap: () => void;
  /**
   * Writes the plan where the format's add-on reads it; X-Plane's Output/FMS plans by
   * default. `name` replaces the ORIGDEST file name.
   */
  exportPlan: (format?: PlanExportFormatId, name?: string) => Promise<string | null>;
  startAtDeparture: () => void;
  /** The last plans the planner put away, newest first. */
  previousPlans: PreviousPlan[];
  /** Keeps the current plan in the list; called before something replaces or clears it. */
  rememberPlan: () => void;
  /** Loads a previous plan (by its `savedAt`) into the planner, keeping the current one. */
  restorePreviousPlan: (savedAt: number) => void;
  removePreviousPlan: (savedAt: number) => void;
  /** A cleared draft can be recovered until a replacement has both endpoints. */
  undoDraft: SavedDraft | null;
  reset: () => SavedDraft;
  /** Puts back a draft that `reset` returned. */
  restoreDraft: (draft: SavedDraft) => void;
}

let resolveRequest = 0;
/** The draft the current result answers; the same draft is not sent again. */
let resolvedDraft: string | null = null;

function draftKey(state: PlanDraft): string {
  return JSON.stringify([
    state.departure?.icao,
    state.departure?.runway,
    state.arrival?.icao,
    state.arrival?.runway,
    state.routeText,
    state.cruiseAltitudeFt,
  ]);
}

/**
 * The route is the router's to replace: it is what the router last wrote. A route the pilot
 * typed or edited is theirs, and only the pilot changes it.
 */
export function routerOwnsRoute(
  state: Pick<PlanBuilderState, 'routeText' | 'autoRoutedText'>
): boolean {
  return state.routeText !== '' && state.routeText === state.autoRoutedText;
}

/** Takes the planner's plan off the map; a plan loaded from SimBrief or a file stays. */
function clearDrawnPlan(departure: PlanEndpoint | null, arrival: PlanEndpoint | null): void {
  const map = useFlightPlanStore.getState();
  if (!departure || !arrival || !map.fmsData || map.simbriefData) return;
  if (map.fileName === `${departure.icao}-${arrival.icao}`) map.clearFlightPlan();
}

/** Persist migrations, one step per version, cascading; exported for the tests. */
export function migratePlanBuilderState(persisted: unknown, version: number): unknown {
  const state = persisted as Record<string, unknown>;
  if (version < 2) {
    // No field rewrite needed; kept as an explicit step so the cascade stays complete.
  }
  if (version < 3) {
    state.exploreMinStand = 'any';
  }
  if (version < 4) {
    state.previousPlans = [];
  }
  if (version < 5) {
    state.planAircraft = null;
    // The class toggle is gone; the class now comes from the aircraft.
    state.aircraftClass = null;
  }
  if (version < 6) {
    // Older versions let an approach be picked for another runway (an ILS 08L on runway 27R):
    // the approach list did not filter by runway. Such an approach is dropped, and the planner
    // suggests one for the runway again.
    dropOffRunwayApproach(state.arrival);
    if (Array.isArray(state.previousPlans)) {
      for (const plan of state.previousPlans as { arrival?: unknown }[]) {
        dropOffRunwayApproach(plan?.arrival);
      }
    }
  }
  if (version < 7) {
    state.takeoffTimeMs = null;
  }
  // Version 8 adds the arrival's `customFinal`, the figures of a final the pilot sets. A
  // draft without it uses the defaults, so there is nothing to fill in.
  return state;
}

/** Removes an arrival's approach whose ident names a runway other than the arrival runway. */
function dropOffRunwayApproach(arrival: unknown): void {
  if (!isRecord(arrival) || !isRecord(arrival.approach)) return;
  const { runway } = arrival;
  const name = arrival.approach.name;
  if (typeof runway !== 'string' || typeof name !== 'string') return;
  const approachFor = approachRunway(name);
  if (approachFor && approachFor !== runway.toUpperCase()) delete arrival.approach;
}

export const usePlanBuilderStore = create<PlanBuilderState>()(
  persist(
    (set, get) => ({
      departure: null,
      arrival: null,
      alternate: null,
      routeText: '',
      cruiseAltitudeFt: null,
      isOpen: false,
      panel: 'full',
      explore: null,
      simbriefPane: false,
      setSimbriefPane: (open) =>
        set(open ? { simbriefPane: true, explore: null } : { simbriefPane: false }),
      status: 'idle',
      result: null,
      procedures: {},
      savedPath: null,
      autoRouting: false,
      autoRoutedText: null,
      routeNotes: [],
      routeSource: null,
      addRouteNote: (note) => set((state) => ({ routeNotes: [...state.routeNotes, note] })),
      setRouteSource: (source) => set({ routeSource: source }),
      linkAirac: null,
      setLinkAirac: (cycle) => set({ linkAirac: cycle }),
      filedProcedures: null,
      setFiledProcedures: (filed) => set({ filedProcedures: filed }),
      loadFiledPlan: (draft) => {
        get().rememberPlan();
        clearDrawnPlan(get().departure, get().arrival);
        resolvedDraft = null;
        set({
          isOpen: true,
          undoDraft: null,
          departure: draft.departure,
          arrival: draft.arrival,
          alternate: draft.alternate ?? null,
          routeText: draft.routeText,
          cruiseAltitudeFt: draft.cruiseAltitudeFt,
          filedProcedures: draft.filed,
          status: 'idle',
          result: null,
          procedures: {},
          savedPath: null,
          autoRoutedText: null,
          routeNotes: [],
          routeSource: null,
          linkAirac: null,
        });
      },

      // Asking for the planner shows the plan, also when the SimBrief pane was over it.
      open: () => set({ isOpen: true, panel: 'full', simbriefPane: false }),
      close: () => set({ isOpen: false, panel: 'full', explore: null, simbriefPane: false }),
      // The Explore flyout hangs off the full panel only.
      setPanel: (panel) =>
        set(panel === 'full' ? { panel } : { panel, explore: null, simbriefPane: false }),
      setExplore: (tab) => set({ explore: tab }),
      openExplore: (tab) => set({ isOpen: true, panel: 'full', explore: tab, simbriefPane: false }),

      // A route belongs to its pair of airports; changing either end starts the enroute part over.
      setDeparture: (endpoint) =>
        set((state) => {
          if (!endpoint) clearDrawnPlan(state.departure, state.arrival);
          return {
            departure: endpoint,
            undoDraft: endpoint && state.arrival ? null : state.undoDraft,
            ...(endpoint?.icao !== state.departure?.icao
              ? {
                  previousPlans: withPreviousPlan(state.previousPlans, draftOf(state), Date.now()),
                  routeText: '',
                  cruiseAltitudeFt: null,
                  result: null,
                  routeNotes: [],
                  routeSource: null,
                  linkAirac: null,
                }
              : {}),
            savedPath: null,
          };
        }),
      setArrival: (endpoint) =>
        set((state) => {
          if (!endpoint) clearDrawnPlan(state.departure, state.arrival);
          return {
            arrival: endpoint,
            undoDraft: endpoint && state.departure ? null : state.undoDraft,
            ...(endpoint?.icao !== state.arrival?.icao
              ? {
                  previousPlans: withPreviousPlan(state.previousPlans, draftOf(state), Date.now()),
                  routeText: '',
                  cruiseAltitudeFt: null,
                  result: null,
                  alternate: null,
                  routeNotes: [],
                  routeSource: null,
                  linkAirac: null,
                }
              : {}),
            savedPath: null,
          };
        }),
      setCustomFinal: (final) =>
        set((state) =>
          state.arrival
            ? { arrival: { ...state.arrival, customFinal: final }, savedPath: null }
            : {}
        ),
      setAlternate: (endpoint) => set({ alternate: endpoint }),
      trackRequest: null,
      requestTrack: (track) => set({ trackRequest: { track } }),
      clearTrackRequest: () => set({ trackRequest: null }),
      aircraftClass: null,
      exploreMinStand: 'any',
      // The cruise cap differs per class, so the suggestion is redone.
      setExploreMinStand: (filter) => set({ exploreMinStand: filter }),
      setAircraftClass: (cls) => set({ aircraftClass: cls, cruiseAltitudeFt: null }),
      planAircraft: null,
      setPlanAircraft: (aircraft) =>
        set({
          planAircraft: aircraft,
          aircraftClass: aircraft?.cls ?? null,
          cruiseAltitudeFt: null,
        }),
      setRunway: (end, runway, runwayEnd) =>
        set((state) => {
          const endpoint = state[end];
          if (!endpoint) return {};
          // Same runway, geometry arriving later: keep the procedures.
          if (runway === endpoint.runway) return { [end]: { ...endpoint, runwayEnd } };
          // A runway change invalidates procedures published for the old one.
          const cleared =
            end === 'departure' ? { sid: undefined } : { star: undefined, approach: undefined };
          return { [end]: { ...endpoint, runway, runwayEnd, ...cleared }, savedPath: null };
        }),
      setProcedureChoice: (kind, choice) =>
        set((state) => {
          const end = kind === 'sid' ? 'departure' : 'arrival';
          const endpoint = state[end];
          if (!endpoint) return {};
          return { [end]: { ...endpoint, [kind]: choice }, savedPath: null };
        }),
      setResolvedProcedures: (parts) => {
        set({ procedures: parts });
        if (get().isOpen && get().result) get().showOnMap();
      },
      swapEndpoints: () =>
        set((state) => {
          clearDrawnPlan(state.departure, state.arrival);
          return {
            previousPlans: withPreviousPlan(state.previousPlans, draftOf(state), Date.now()),
            departure: state.arrival
              ? { ...state.arrival, sid: undefined, star: undefined, approach: undefined }
              : null,
            arrival: state.departure
              ? { ...state.departure, sid: undefined, star: undefined, approach: undefined }
              : null,
            // The return leg is a new plan: one-way airways and NAT tracks cannot be flown
            // backwards, the cruise parity flips with the direction, and the alternate
            // belongs to the other airport. Clearing them lets the dialog suggest each again
            // and route once, as it does for a new pair of airports.
            routeText: '',
            cruiseAltitudeFt: null,
            result: null,
            alternate: null,
            procedures: {},
            savedPath: null,
            routeNotes: [],
            routeSource: null,
            linkAirac: null,
          };
        }),
      // Typed text starts over: notes about the previous text no longer apply.
      setRouteText: (text) =>
        set({
          routeText: text,
          savedPath: null,
          routeNotes: [],
          routeSource: null,
          linkAirac: null,
        }),
      editRouteOnMap: async (text) => {
        get().setRouteText(text);
        await get().resolve();
        // An open planner is redrawn by the resolve itself.
        if (get().result && !get().isOpen) get().showOnMap();
      },
      setRouteSteps: (text) =>
        set((state) => ({
          routeText: text,
          autoRoutedText: routerOwnsRoute(state) ? text : state.autoRoutedText,
          savedPath: null,
        })),
      takeoffTimeMs: null,
      setTakeoffTime: (ms) => set({ takeoffTimeMs: ms }),
      removeRouteToken: (index) =>
        set((state) => {
          const tokens = tokenizeRoute(state.routeText);
          tokens.splice(index, 1);
          return { routeText: tokens.join(' '), savedPath: null };
        }),
      setCruiseAltitude: (feet) => set({ cruiseAltitudeFt: feet, savedPath: null }),
      adjustCruiseAltitude: () => {
        const { result, procedures, departure, arrival, cruiseAltitudeFt } = get();
        if (!result || !departure || !arrival) return;
        const band = cruiseBand(result.levels, procedureFloorFt(procedures));
        const adjusted = adjustCruiseAltitudeFt(
          cruiseAltitudeFt,
          band,
          planIsEastbound(departure, arrival)
        );
        if (adjusted !== cruiseAltitudeFt) set({ cruiseAltitudeFt: adjusted, savedPath: null });
      },

      resolve: async () => {
        const { departure, arrival, routeText, cruiseAltitudeFt } = get();
        if (!departure || !arrival) {
          set({ status: 'idle', result: null });
          return;
        }
        const key = draftKey(get());
        if (get().status === 'ready' && get().result && resolvedDraft === key) return;
        const request = ++resolveRequest;
        set({ status: 'resolving' });
        try {
          const result = await window.flightPlanAPI.resolveRoute({
            departure,
            arrival,
            routeText,
            cruiseAltitudeFt,
          });
          if (request !== resolveRequest) return;
          resolvedDraft = result ? key : null;
          set(result ? { status: 'ready', result } : { status: 'error', result: null });
          // The map is the preview: every successful resolve redraws while the panel is open.
          if (result && get().isOpen) get().showOnMap();
        } catch (err) {
          if (request !== resolveRequest) return;
          logger.flight.error('Route resolution failed', err);
          set({ status: 'error', result: null });
        }
      },

      autoRoute: async (joins, track) => {
        const { departure, arrival, routeText, cruiseAltitudeFt, procedures } = get();
        if (!departure || !arrival) return false;
        set({ autoRouting: true });
        try {
          const exit = procedureExit(procedures.sid);
          const entry = procedureEntry(procedures.star ?? procedures.approach);
          const result = await window.flightPlanAPI.autoRoute({
            airways: useSettingsStore.getState().planner.airways,
            directLegs: useSettingsStore.getState().planner.directLegs,
            restrictedAirspace: useSettingsStore.getState().planner.restrictedAirspace,
            departure,
            arrival,
            routeText,
            cruiseAltitudeFt,
            routeFrom: exit && { latitude: exit.latitude, longitude: exit.longitude },
            routeTo: entry && { latitude: entry.latitude, longitude: entry.longitude },
            // Candidates only matter while that end has no procedure fixed yet.
            exits: exit ? undefined : joins?.exits,
            entries: entry ? undefined : joins?.entries,
            track: track ?? undefined,
          });
          if (!result) return false;
          set({ routeText: result.routeText, autoRoutedText: result.routeText, savedPath: null });
          if (result.sid) get().setProcedureChoice('sid', result.sid);
          if (result.star) get().setProcedureChoice('star', result.star);
          // The router's text needs no typing pause: resolve now, and the dialog's own
          // debounced resolve finds the draft already answered.
          await get().resolve();
          return true;
        } catch (err) {
          logger.flight.error('Auto route failed', err);
          return false;
        } finally {
          set({ autoRouting: false });
        }
      },

      composed: () => {
        const { result, procedures, departure, arrival, alternate, routeText } = get();
        if (!result) return null;
        const plan = composePlan(result.plan, procedures);
        const runwayEnds = { departure: departure?.runwayEnd, arrival: arrival?.runwayEnd };
        const alt = alternate
          ? { icao: alternate.icao, latitude: alternate.latitude, longitude: alternate.longitude }
          : undefined;
        return {
          plan,
          enriched: {
            ...enrichedFromPlan(plan, {
              runwayEnds,
              firstTurn: sidFirstTurn(procedures.sid),
              initialClimbNm: sidInitialClimbNm(procedures.sid, departure?.runwayEnd?.lengthNm),
              procedurePaths: builtProcedurePaths(procedures, departure?.runwayEnd),
              alternate: alt,
            }),
            stepClimbs: locateRouteSteps(
              plan.waypoints.map((w) => w.id),
              routeSteps(routeText)
            ),
          },
        };
      },

      showOnMap: () => {
        const { departure, arrival } = get();
        const composed = get().composed();
        if (!composed || !departure || !arrival) return;
        useFlightPlanStore.setState({
          fmsData: composed.enriched,
          simbriefData: null,
          fileName: `${departure.icao}-${arrival.icao}`,
          isEnriching: false,
          selectedWaypointIndex: null,
          showFlightPlanBar: true,
          departure: {
            icao: departure.icao,
            runway: departure.runway,
            procedure: composed.plan.departure.sid,
            transition: composed.plan.departure.sidTransition,
          },
          arrival: {
            icao: arrival.icao,
            runway: arrival.runway,
            procedure: composed.plan.arrival.star,
            transition: composed.plan.arrival.starTransition,
          },
        });
        void addStationData(composed.enriched);
      },

      exportPlan: async (format = 'xplane', name) => {
        const { departure, arrival, result, procedures, cruiseAltitudeFt } = get();
        if (!result || !departure || !arrival) return null;
        const file = buildExportFile(format, result.plan, procedures, cruiseAltitudeFt, name);
        const response = await window.flightPlanAPI.exportPlan({ format, ...file });
        if (!response.success || !response.path) {
          throw new PlanExportError(response.error ?? 'save failed', response.code);
        }
        set({ savedPath: response.path });
        return response.path;
      },

      startAtDeparture: () => {
        const { departure } = get();
        if (!departure) return;
        useAppStore.getState().requestSelectAirport(departure.icao);
        // The planner stays, as the compact read-out, beside the airport it just opened.
        set({ panel: 'half', explore: null, simbriefPane: false });
      },

      undoDraft: null,
      reset: () => {
        const { departure, arrival, alternate, routeText, cruiseAltitudeFt, aircraftClass } = get();
        const previous = {
          departure,
          arrival,
          alternate,
          routeText,
          cruiseAltitudeFt,
          aircraftClass,
        };
        get().rememberPlan();
        clearDrawnPlan(departure, arrival);
        resolvedDraft = null;
        set({
          undoDraft: departure || arrival || routeText ? previous : null,
          departure: null,
          arrival: null,
          alternate: null,
          routeText: '',
          cruiseAltitudeFt: null,
          status: 'idle',
          result: null,
          procedures: {},
          savedPath: null,
          routeNotes: [],
          routeSource: null,
          linkAirac: null,
        });
        return previous;
      },

      previousPlans: [],
      rememberPlan: () =>
        set((state) => ({
          previousPlans: withPreviousPlan(state.previousPlans, draftOf(state), Date.now()),
        })),
      restorePreviousPlan: (savedAt) => {
        const plan = get().previousPlans.find((p) => p.savedAt === savedAt);
        if (!plan) return;
        get().rememberPlan();
        clearDrawnPlan(get().departure, get().arrival);
        get().restoreDraft(draftOf(plan));
        set((state) => ({
          isOpen: true,
          previousPlans: state.previousPlans.filter((p) => p.savedAt !== savedAt),
        }));
      },
      removePreviousPlan: (savedAt) =>
        set((state) => ({
          previousPlans: state.previousPlans.filter((p) => p.savedAt !== savedAt),
        })),

      restoreDraft: (draft) => {
        resolvedDraft = null;
        set({
          ...draft,
          undoDraft: null,
          status: 'idle',
          result: null,
          procedures: {},
          savedPath: null,
          routeNotes: [],
          routeSource: null,
          linkAirac: null,
        });
      },
    }),
    {
      name: 'xplane-viz-plan-builder',
      // v2: RunwayEnd gained the optional `elevationFt` (nothing to convert - older saved runway
      // ends simply lack it until the runway is picked again).
      // v3: `exploreMinStand`, the Explore lists' stand size filter.
      // v4: `previousPlans`, the last plans the planner put away.
      // v5: `planAircraft`, the aircraft picked in the planner; the old class pick is dropped.
      // v6: an approach saved for another runway than the arrival's is dropped.
      // v7: `takeoffTimeMs`, the planned takeoff time.
      version: 8,
      migrate: migratePlanBuilderState,
      partialize: (state) => ({
        departure: state.departure,
        arrival: state.arrival,
        alternate: state.alternate,
        aircraftClass: state.aircraftClass,
        routeText: state.routeText,
        cruiseAltitudeFt: state.cruiseAltitudeFt,
        exploreMinStand: state.exploreMinStand,
        previousPlans: state.previousPlans,
        planAircraft: state.planAircraft,
        takeoffTimeMs: state.takeoffTimeMs,
      }),
    }
  )
);
