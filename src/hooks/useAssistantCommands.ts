import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { rankAirports } from '@/components/dialogs/FlightPlanBuilder/AirportPicker';
import {
  fuelOnRoute,
  fuelRouteProfile,
} from '@/components/dialogs/FlightPlanBuilder/hooks/usePlanFuel';
import { DEFAULT_WIND_LAYER } from '@/components/dialogs/LaunchDialog/weatherTypes';
import type { AircraftInfo, PluginInfo, SceneryEntry } from '@/lib/addonManager/core/types';
import type { ApplyOutcome, ProfilesState } from '@/lib/addonManager/profiles/types';
import { airportSceneryWarnings } from '@/lib/addonManager/scenery/airportCheck';
import { rampXPlaneIndices } from '@/lib/airports/rampIndex';
import { startRunways } from '@/lib/airports/startRunways';
import { findAirport } from '@/lib/airports/xplaneCode';
import {
  addonAnswer,
  aircraftRows,
  applyAnswer,
  findSetup,
  pluginRows,
  sceneryRows,
  sceneryWarningAnswer,
  setupsAnswer,
} from '@/lib/assistant/addons';
import { logbookEntry, simbriefBriefing } from '@/lib/assistant/briefing';
import { fuelAnswer } from '@/lib/assistant/fuel';
import { gatesNamed, listGates } from '@/lib/assistant/gates';
import { busiestStaffed, onlineAtAirport, searchPilots } from '@/lib/assistant/online';
import {
  ASSISTANT_TOOLS,
  type AssistantCommand,
  type AssistantToolOutcome,
} from '@/lib/assistant/tools';
import { conditionsByAirport, destinationsAnswer, searchWeather } from '@/lib/assistant/weather';
import type { LatLon } from '@/lib/flightplan/builder/geometry';
import { proceduresForRunway } from '@/lib/flightplan/builder/procedures';
import { DEFAULT_RANDOM_ROUTE_COUNT, findRandomRoutes } from '@/lib/flightplan/builder/randomRoute';
import type { ProcedureChoice, RouteIssue } from '@/lib/flightplan/builder/types';
import { timesAlongRoute, upcomingTakeoff } from '@/lib/flightplan/departureTime';
import { cruiseAltitudeFor } from '@/lib/flightplan/profile/cruiseAltitude';
import { staffedCallsignPrefixes } from '@/lib/networkTraffic/stations';
import { builtinProfile } from '@/lib/performance/builtin';
import { planFuel } from '@/lib/performance/fuelPlan';
import { planningClassOf, resolvePlanAircraft } from '@/lib/performance/planAircraft';
import { planningProfile } from '@/lib/performance/planningProfile';
import { measuredType } from '@/lib/performance/recorded';
import { planWeights, tankPercentagesForFuel, weightLimitsFor } from '@/lib/performance/weights';
import { type WindSample, windSamplePoints } from '@/lib/performance/windsAloft';
import { resolveFmsTargets } from '@/lib/simbrief/fmsTargets';
import { planGateRoute, routeSummary } from '@/lib/taxiGraph';
import { writeFtgRoute } from '@/lib/taxiGraph/ftgExport';
import { airSpeedToMs } from '@/lib/utils/airStartSpeed';
import { sleep } from '@/lib/utils/async';
import { formatFrequency } from '@/lib/utils/format';
import { metersToFeet, runwayLengthFeet } from '@/lib/utils/geomath';
import logger from '@/lib/utils/loggerRenderer';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import type { MetarObservation, WeatherCategory } from '@/lib/weatherScan/parseMetarFeed';
import type { Airport } from '@/lib/xplaneServices/dataService';
import type { NavDataSources } from '@/lib/xplaneServices/dataService/cycleInfo';
import {
  addonAircraftQuery,
  addonPluginsQuery,
  addonProfilesQuery,
  applyAddonSetup,
  invalidateAddons,
  restorePreviousAddonSetup,
  sceneryListQuery,
} from '@/queries/useAddonManager';
import { airportsListQuery } from '@/queries/useAirportsListQuery';
import { airportProceduresQuery } from '@/queries/useAppQuery';
import { flightDetailQuery, flightsListQuery } from '@/queries/useFlightsQuery';
import { ivaoDataQuery } from '@/queries/useIvaoQuery';
import { aircraftListQuery } from '@/queries/useLaunchQuery';
import { networkPilots, networkStations } from '@/queries/useNetworkTraffic';
import { sendFmsFile, simbriefLatestQuery } from '@/queries/useSimbriefQuery';
import { vatsimDataQuery } from '@/queries/useVatsimQuery';
import { weatherScanQuery } from '@/queries/useWeatherScanQuery';
import { windsAloftQuery } from '@/queries/useWindsAloft';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useLaunchStore } from '@/stores/launchStore';
import { useMapStore } from '@/stores/mapStore';
import { usePerformanceStore } from '@/stores/performanceStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { planePositionFrom, usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTaxiRouteStore } from '@/stores/taxiRouteStore';
import type { Aircraft } from '@/types/aircraft';
import type { FlightDetail, FlightSummary } from '@/types/flightRecorder';
import type { ResolvedAirportProcedures, ResolvedProcedure } from '@/types/navigation';
import type { NetworkId, NetworkPilot, NetworkStation } from '@/types/networkTraffic';
import type { SimBriefOFP } from '@/types/simbrief';
import type { Milliseconds, Pounds } from '@/types/units';
import { runAppAction } from './useAppActions';

export interface AssistantContext {
  t: (key: string, options?: Record<string, unknown>) => string;
  airports: () => Airport[];
  aircraft: () => Promise<Aircraft[]>;
  navData: () => Promise<NavDataSources | null>;
  procedures: (icao: string) => Promise<ResolvedAirportProcedures | null>;
  /** The latest OFP of the SimBrief account in Settings; throws when SimBrief refuses. */
  simbrief: (user: string) => Promise<SimBriefOFP>;
  flights: () => Promise<FlightSummary[]>;
  flight: (id: string) => Promise<FlightDetail | null>;
  /** The forecast upper winds at the points, each at the time it is flown over. */
  windsAloft: (points: LatLon[], timesMs: Milliseconds[]) => Promise<WindSample[]>;
  /** A network's feed in the shared shape; throws when it cannot be reached. */
  network: (id: NetworkId) => Promise<{ pilots: NetworkPilot[]; stations: NetworkStation[] }>;
  /** The current METAR of every reporting airport; throws when the feed cannot be reached. */
  weatherScan: () => Promise<MetarObservation[]>;
  addons: {
    scenery: () => Promise<SceneryEntry[]>;
    aircraft: () => Promise<AircraftInfo[]>;
    plugins: () => Promise<PluginInfo[]>;
    setups: () => Promise<ProfilesState>;
    /** Applies a saved setup and keeps the one in force before. */
    apply: (id: string) => Promise<ApplyOutcome>;
    restorePrevious: () => Promise<ApplyOutcome>;
  };
}

/** Most gates or aircraft one answer lists; the rest are counted. */
const LIST_LIMIT = 300;
const AIRPORT_LOAD_MS = 20_000;
const SELECT_MS = 5_000;
const RESOLVE_MS = 20_000;
const LAUNCH_START_MS = 15_000;
const LAUNCH_MS = 120_000;
const TAXI_GRAPH_MS = 5_000;
const TAXI_PANEL_MS = 1_500;
/** The map's fly-to takes 1.5 s. */
const MAP_MOVE_MS = 1_800;
/** Staffed airports one get_online_traffic answer holds unless the assistant asks for more. */
const ONLINE_LIST_DEFAULT = 15;
const WEATHER_UNREACHABLE = 'The weather reports could not be fetched. Try again in a minute.';
const ADDONS_UNREADABLE =
  'X-Dispatch could not read the add-ons. Check the X-Plane folder in Settings.';
/** Flights one list_flights answer holds unless the assistant asks for more. */
const FLIGHT_LIST_DEFAULT = 10;

/** The planner's route warnings, in plain English for the assistant (the window shows them translated). */
const ROUTE_ISSUE_TEXT: Record<RouteIssue, string> = {
  notFound: 'Not in the navigation database',
  airwayNoFixBefore: 'An airway needs a fix before it',
  airwayNoFixAfter: 'An airway needs a fix after it',
  airwayExitUnknown: 'The fix after this airway is unknown',
  airwayNotJoined: 'This airway does not connect the fixes either side',
  airwayEndsAtCoordinate: 'An airway must end at a fix, not a coordinate',
  trackPartial: 'A track designator is filed only for the whole track; file its points instead',
  airwayWrongWay: 'This airway is one-way and the route flies it the wrong way',
  airwayLevel: 'The cruise level is outside the levels this airway is published for',
  procedureName: 'A SID or STAR name; choose those with set_procedures',
};

const fail = (error: string): AssistantToolOutcome => ({ ok: false, error });
const done = (data: unknown): AssistantToolOutcome => ({ ok: true, data });

/** Polls until `check` holds; false when it never does. */
async function waitFor(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await sleep(100);
  }
  return true;
}

const sameName = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

function planSummary() {
  const b = usePlanBuilderStore.getState();
  return {
    planner_open: b.isOpen,
    from: b.departure?.icao ?? null,
    to: b.arrival?.icao ?? null,
    route: b.routeText,
    cruise_altitude_ft: b.cruiseAltitudeFt,
    departure_runway: b.departure?.runway ?? null,
    arrival_runway: b.arrival?.runway ?? null,
    sid: b.departure?.sid?.name ?? null,
    star: b.arrival?.star?.name ?? null,
    approach: b.arrival?.approach?.name ?? null,
    status: b.status,
    distance_nm: b.result ? Math.round(b.result.distanceNm) : null,
    route_problems: (b.result?.tokens ?? [])
      .filter((token) => token.status !== 'ok')
      .map((token) => ({
        text: token.text,
        severity: token.status === 'warning' ? 'warning' : 'not used',
        problem: token.issue ? ROUTE_ISSUE_TEXT[token.issue] : 'Not understood',
        ...(token.levels && { airway_levels_ft: token.levels }),
      })),
  };
}

function flightSummary() {
  const l = useLaunchStore.getState();
  const weather = l.weatherConfig;
  return {
    aircraft: l.selectedAircraft?.name ?? null,
    livery: l.selectedAircraft ? l.selectedLivery : null,
    fuel_percent_by_tank: l.tankPercentages,
    payload_stations: (l.selectedAircraft?.payloadStations ?? []).map((station, i) => ({
      name: station.name,
      lbs: l.payloadWeights[i] ?? 0,
      max_lbs: station.maxWeight,
    })),
    weather:
      weather.mode === 'real' ? 'real' : weather.mode === 'custom' ? 'custom' : weather.preset,
    use_real_time: l.useRealWorldTime,
    hour: l.timeOfDay,
    cold_and_dark: l.coldAndDark,
  };
}

function startSummary() {
  const sp = useAppStore.getState().startPosition;
  if (!sp) return null;
  if (sp.type === 'custom') {
    const mode = sp.customStartMode ?? 'ground';
    return {
      kind: 'anywhere',
      mode,
      latitude: sp.latitude,
      longitude: sp.longitude,
      heading_deg: sp.heading,
      ...(mode === 'air' && {
        altitude_ft: sp.airAltitudeM != null ? Math.round(sp.airAltitudeM / METERS_PER_FOOT) : null,
        speed_set: sp.airSpeedMs != null,
      }),
      ...((mode === 'carrier' || mode === 'frigate') && {
        deck_position: sp.boatPosition ?? null,
        final_approach_nm: sp.boatApproachNm ?? null,
      }),
    };
  }
  return {
    kind: sp.type === 'ramp' ? 'gate' : sp.isHelipad ? 'helipad' : 'runway',
    name: sp.name.trim(),
    airport: sp.airport,
    ...(sp.approachDistanceNm != null && { final_approach_nm: sp.approachDistanceNm }),
  };
}

/** The taxi route on the map, as the panel reads it; null when there is none. */
function taxiSummary() {
  const taxi = useTaxiRouteStore.getState();
  const summary = taxi.mode === 'network' ? routeSummary(taxi.graph, taxi.networkNodeIds) : null;
  if (!summary) return null;
  return {
    airport: taxi.activeTaxiIcao,
    end: taxi.direction,
    runway: taxi.selectedRunway,
    taxiways: summary.taxiways,
    distance_m: Math.round(summary.meters),
  };
}

function mapSummary() {
  const m = useMapStore.getState();
  return {
    zoom: Number(m.currentZoom.toFixed(1)),
    layers: {
      navaids: m.navVisibility.navaids,
      ils: m.navVisibility.ils,
      airspaces: m.navVisibility.airspaces,
      nat_tracks: m.navVisibility.natTracks,
      weather_radar: m.weatherRadarEnabled,
      satellite_clouds: m.cloudLayerEnabled,
      vatsim: m.vatsimEnabled,
      ivao: m.ivaoEnabled,
      sim_traffic: m.simTrafficEnabled,
      flight_trail: m.flightTrailEnabled,
      range_rings: m.rangeRingsEnabled,
      follow_aircraft: m.followPlane,
    },
  };
}

function simbriefSummary() {
  const ofp = useFlightPlanStore.getState().simbriefData;
  return {
    account_set: useSettingsStore.getState().simbrief.pilotId !== '',
    imported: ofp ? `${ofp.origin.icao_code}-${ofp.destination.icao_code}` : null,
    fms_targets: useSettingsStore.getState().simbrief.fmsExportTargets.map((t) => t.label),
  };
}

/** The OFP of the account in Settings, or the reason there is none. */
async function latestOfp(ctx: AssistantContext): Promise<SimBriefOFP | string> {
  const user = useSettingsStore.getState().simbrief.pilotId;
  if (!user) {
    return 'No SimBrief account is set. The pilot adds a username or Pilot ID in Settings > SimBrief.';
  }
  try {
    return await ctx.simbrief(user);
  } catch (err) {
    return `SimBrief did not return a flight plan: ${(err as Error).message}`;
  }
}

function airportSummary() {
  const app = useAppStore.getState();
  const data = app.selectedAirportData;
  if (!app.selectedICAO || !data) return null;
  return {
    icao: app.selectedICAO,
    name: data.name,
    runways: startRunways(data).flatMap((r) => r.ends.map((e) => e.name)),
    gates: data.startupLocations.length,
    helipads: data.helipads.length,
  };
}

function state() {
  return {
    airport: airportSummary(),
    start_position: startSummary(),
    plan: planSummary(),
    next_flight: flightSummary(),
    taxi_route: taxiSummary(),
    simbrief: simbriefSummary(),
    map: mapSummary(),
    launch_dialog_open: useAppStore.getState().showLaunchDialog,
    xplane_connected: usePlaneStore.getState().connected,
  };
}

/** The raw METAR and TAF for an airport; null where the service has none. */
async function weatherReport(icao: string) {
  const [metar, taf] = await Promise.all([
    window.airportAPI.fetchMetar(icao),
    window.airportAPI.fetchTaf(icao),
  ]);
  return {
    metar: metar.error ? null : (metar.data ?? null),
    taf: taf.error ? null : (taf.data ?? null),
  };
}

function missingForLaunch(): string[] {
  // The window asks for the same two things: a start position (an airport one or a pin) and an aircraft.
  return [
    !useAppStore.getState().startPosition && 'start position',
    !useLaunchStore.getState().selectedAircraft && 'aircraft',
  ].filter((entry): entry is string => typeof entry === 'string');
}

/** The planner's own fuel plan for the route and aircraft it holds, worked out the same way. */
async function planFuelForAssistant(ctx: AssistantContext): Promise<AssistantToolOutcome> {
  const builder = usePlanBuilderStore.getState();
  const plan = useFlightPlanStore.getState().fmsData;
  if (builder.status !== 'ready' || !builder.result || !plan) {
    return fail('The flight planner has no resolved route. Use set_route first.');
  }
  const cruiseFt = cruiseAltitudeFor(plan, builder.cruiseAltitudeFt);
  if (!cruiseFt) return fail('Set a cruise altitude with set_route first.');
  const launch = useLaunchStore.getState();
  const setup = launch.selectedAircraft;
  const sim = usePlaneStore.getState().state;
  const aircraft = resolvePlanAircraft(builder.planAircraft, sim?.icaoType, setup);
  if (!aircraft) return fail('Choose an aircraft first (choose_aircraft).');

  const builtin = builtinProfile(aircraft.icao);
  const pilotProfile = usePerformanceStore.getState().profiles[aircraft.icao]?.profile;
  const measured =
    !pilotProfile && !builtin ? measuredType(await ctx.flights(), aircraft.icao) : null;
  const settings = useSettingsStore.getState().planner;
  const perf = planningProfile({
    pilotProfile,
    builtin,
    measured,
    cls: builder.aircraftClass ?? planningClassOf(aircraft, setup, sim?.aircraftCategory),
    policy: {
      reserveMinutes: settings.reserveMinutes,
      contingencyPercent: settings.contingencyPercent,
      taxiMinutes: settings.taxiMinutes,
    },
    usableFuelLbs: aircraft.usableFuelLbs,
  });
  if (!perf) {
    return fail(
      `X-Dispatch has no performance figures for the ${aircraft.icao}, so it cannot plan its fuel and will not guess. The pilot can add a profile for it in the flight planner.`
    );
  }
  const route = fuelRouteProfile(perf, plan, ctx.airports(), cruiseFt);
  if (!route) {
    return fail('The route is too short for this cruise altitude. Lower it with set_route.');
  }

  let samples: WindSample[] | undefined;
  if (settings.windsAloft) {
    const points = windSamplePoints(route.points);
    // The time the pilot set, else now: near enough to pick the forecast hour.
    const now = Date.now() as Milliseconds;
    const takeoffMs = upcomingTakeoff(builder.takeoffTimeMs, now) ?? now;
    const times = timesAlongRoute(takeoffMs, planFuel(perf, route).tripMinutes, points.length);
    // Without a forecast the plan is flown in still air, and the answer says so.
    samples = await ctx.windsAloft(points, times).catch(() => undefined);
  }
  const fuel = fuelOnRoute(perf, route, builder.arrival, builder.alternate ?? null, samples);

  // Payload and tanks belong to the Flight setup aircraft, so they count only for its type.
  const same = setup && setup.icao.trim().toUpperCase() === aircraft.icao ? setup : null;
  const payloadLbs = launch.payloadWeights.reduce((sum, w) => sum + w, 0) as Pounds;
  return done(
    fuelAnswer({
      aircraft,
      profileFrom: pilotProfile ? 'pilot' : builtin ? 'built-in' : 'measured on flights',
      fuel,
      wind: samples ? 'forecast' : 'still air',
      alternate: builder.alternate?.icao ?? null,
      weights: same
        ? planWeights(weightLimitsFor(same, builtin?.limits ?? null), payloadLbs, fuel)
        : null,
      tanksPercent: same ? (tankPercentagesForFuel(same, fuel.blockFuelLbs)[0] ?? null) : null,
    })
  );
}

function findAircraft(list: Aircraft[], name: string): Aircraft | string {
  const exact = list.filter((a) => sameName(a.name, name));
  if (exact.length === 1) return exact[0]!;
  const needle = name.trim().toUpperCase();
  const partial = exact.length ? exact : list.filter((a) => a.name.toUpperCase().includes(needle));
  if (partial.length === 1) return partial[0]!;
  if (partial.length === 0) return `No installed aircraft is named "${name}". Use list_aircraft.`;
  const names = partial.slice(0, 10).map((a) => a.name);
  return `"${name}" matches several aircraft: ${names.join(', ')}. Give the full name.`;
}

export async function runAssistantCommand(
  command: AssistantCommand,
  ctx: AssistantContext
): Promise<AssistantToolOutcome> {
  const app = useAppStore.getState();
  switch (command.name) {
    case 'get_state': {
      const nav = (await ctx.navData())?.global;
      return done({
        ...state(),
        navigation_data: nav
          ? { airac_cycle: nav.cycle, provider: nav.provider ?? nav.source, expired: nav.isExpired }
          : null,
      });
    }

    case 'get_airport_info': {
      const data = app.selectedAirportData;
      if (!data || !app.selectedICAO) return fail('No airport is open. Call open_airport first.');
      const weather = await weatherReport(app.selectedICAO);
      return done({
        icao: app.selectedICAO,
        name: data.name,
        latitude: data.latitude,
        longitude: data.longitude,
        elevation_ft: Math.round(data.elevation),
        custom_scenery: app.selectedAirportIsCustom,
        runways: data.runways.map((r) => ({
          ends: r.ends.map((e) => e.name),
          length_ft: Math.round(runwayLengthFeet(r.ends[0], r.ends[1])),
          width_ft: Math.round(metersToFeet(r.width)),
          surface: r.surface_type,
          centerline_lights: r.centerline_lights,
          edge_lights: r.edge_lights,
        })),
        water_runways: data.waterRunways.length,
        helipads: data.helipads.length,
        gates: data.startupLocations.length,
        frequencies: data.frequencies.map((f) => ({
          type: f.type,
          name: f.name,
          mhz: formatFrequency(f.frequency),
        })),
        published_data: data.metadata,
        ...weather,
      });
    }

    case 'get_weather_report':
      return done({ icao: command.args.icao, ...(await weatherReport(command.args.icao)) });

    case 'search_airports': {
      const matches = rankAirports(ctx.airports(), command.args.query);
      return done({
        airports: matches.map((a) => ({
          icao: a.icao,
          name: a.name,
          country: a.country,
          type: a.type,
          runways: a.runwayCount,
        })),
      });
    }

    case 'open_airport': {
      const { tab } = command.args;
      const airport = findAirport(ctx.airports(), command.args.icao);
      if (!airport) {
        return fail(`X-Plane has no airport with the ID ${command.args.icao}.`);
      }
      // The code the app shows the airport under, which the open airport is compared with.
      const icao = airport.icao;
      app.requestSelectAirport(icao);
      const loaded = await waitFor(() => {
        const s = useAppStore.getState();
        return s.selectedICAO === icao && s.selectedAirportData !== null;
      }, AIRPORT_LOAD_MS);
      if (!loaded) return fail(`${icao} did not finish loading.`);
      if (tab) useAppStore.getState().requestAirportTab(icao, tab);
      return done(airportSummary());
    }

    case 'list_start_positions': {
      const data = app.selectedAirportData;
      if (!data) return fail('No airport is open. Call open_airport first.');
      return done({
        airport: app.selectedICAO,
        runway_ends: startRunways(data).flatMap((r) => r.ends.map((e) => e.name)),
        helipads: data.helipads.map((h, i) => ({ helipad: i + 1, name: h.name.trim() })),
        ...listGates(data.startupLocations, command.args),
      });
    }

    case 'choose_start_position': {
      const data = app.selectedAirportData;
      const icao = app.selectedICAO;
      if (!data || !icao) return fail('No airport is open. Call open_airport first.');
      const { kind, name, gate, helipad, final_approach_nm: finalNm } = command.args;
      const current = app.startPosition;
      app.requestAirportTab(icao, 'start');
      if (kind === 'runway') {
        if (!name) return fail('Give the runway end as name, for example "27L".');
        const end = startRunways(data)
          .flatMap((r) => r.ends)
          .find((e) => sameName(e.name, name));
        if (!end) return fail(`${icao} has no runway end ${name}. Use list_start_positions.`);
        const chosen = () => {
          const sp = useAppStore.getState().startPosition;
          return sp?.type === 'runway' && !sp.isHelipad && sameName(sp.name, end.name);
        };
        // Asking for the end that is already chosen would clear it.
        if (!(current && chosen())) app.requestStartRunway(icao, end.name);
        if (!(await waitFor(chosen, SELECT_MS))) return fail('The map did not take that runway.');
        // "On the runway" or "on final", as the two buttons under the runway list.
        const taken = useAppStore.getState().startPosition!;
        if (taken.approachDistanceNm !== finalNm) {
          app.setStartPosition({ ...taken, approachDistanceNm: finalNm, towType: undefined });
        }
        return done(startSummary());
      }
      if (kind === 'helipad') {
        let index: number;
        if (helipad !== undefined) {
          index = helipad - 1;
        } else {
          if (!name) return fail('Give the helipad number from list_start_positions, or its name.');
          const named = data.helipads.flatMap((h, i) => (sameName(h.name, name) ? [i] : []));
          if (named.length > 1) {
            return fail(
              `${icao} has ${named.length} helipads named "${name}" (numbers ${named.map((i) => i + 1).join(', ')}). Choose by helipad number.`
            );
          }
          index = named[0] ?? -1;
        }
        if (!data.helipads[index]) {
          return fail(`${icao} has no such helipad. Use list_start_positions.`);
        }
        const chosen = () => {
          const sp = useAppStore.getState().startPosition;
          return sp?.isHelipad === true && sp.index === index;
        };
        if (!chosen()) app.requestMapCommand({ kind: 'startHelipad', icao, index });
        if (!(await waitFor(chosen, SELECT_MS))) return fail('The map did not take that helipad.');
        return done(startSummary());
      }
      let index: number;
      if (gate !== undefined) {
        index = gate - 1;
        if (!data.startupLocations[index]) {
          return fail(`${icao} has no gate number ${gate}. Use list_start_positions.`);
        }
      } else {
        if (!name) return fail('Give the gate number from list_start_positions, or its name.');
        const named = gatesNamed(data.startupLocations, name);
        if (named.length === 0) {
          return fail(`${icao} has no gate named "${name}". Use list_start_positions.`);
        }
        if (named.length > 1) {
          const numbers = named.slice(0, 20).map((i) => i + 1);
          return fail(
            `${icao} has ${named.length} gates named "${name}" (gate numbers ${numbers.join(', ')}). Call list_start_positions with search to compare them, then choose by gate number.`
          );
        }
        index = named[0]!;
      }
      // Kept here so a wrong index would show up as a failed check, not a wrong gate in the sim.
      const xplaneIndex = rampXPlaneIndices(data.startupLocations)[index];
      const chosen = () => {
        const sp = useAppStore.getState().startPosition;
        return sp?.type === 'ramp' && sp.index === index && sp.xplaneIndex === xplaneIndex;
      };
      if (!chosen()) app.requestStartGate(icao, index);
      if (!(await waitFor(chosen, SELECT_MS))) return fail('The map did not take that gate.');
      return done(startSummary());
    }

    case 'set_route': {
      const { from, to, route, cruise_altitude_ft: cruise } = command.args;
      for (const id of [from, to]) {
        if (id && !findAirport(ctx.airports(), id)) {
          return fail(`X-Plane has no airport with the ID ${id}.`);
        }
      }
      // The same path a xdispatch://route link takes.
      await runAppAction({ kind: 'route', from, to, via: route }, ctx);
      if (cruise !== undefined) usePlanBuilderStore.getState().setCruiseAltitude(cruise);
      // The planner resolves a moment after the last edit; wait for that answer.
      await sleep(900);
      await waitFor(() => usePlanBuilderStore.getState().status !== 'resolving', RESOLVE_MS);
      return done(planSummary());
    }

    case 'auto_route': {
      const builder = usePlanBuilderStore.getState();
      if (!builder.departure || !builder.arrival) {
        return fail('Set the departure and arrival with set_route first.');
      }
      builder.open();
      const found = await builder.autoRoute();
      if (!found) return fail('No airway route was found between those airports.');
      return done(planSummary());
    }

    case 'list_procedures': {
      const builder = usePlanBuilderStore.getState();
      const endpoint = builder[command.args.end];
      if (!endpoint) return fail(`Set the ${command.args.end} airport with set_route first.`);
      const all = await ctx.procedures(endpoint.icao);
      if (!all) return fail(`${endpoint.icao} has no published procedures.`);
      const group = (list: ResolvedProcedure[]) => {
        const byKey = new Map<
          string,
          { name: string; runway: string | null; transitions: string[] }
        >();
        // The FAA's helicopter procedures are not in X-Plane, so the planner leaves them out.
        for (const p of list.filter((entry) => !entry.faaOnly)) {
          const key = `${p.name}|${p.runway ?? ''}`;
          const entry = byKey.get(key) ?? { name: p.name, runway: p.runway, transitions: [] };
          if (p.transition && !entry.transitions.includes(p.transition)) {
            entry.transitions.push(p.transition);
          }
          byKey.set(key, entry);
        }
        return [...byKey.values()].slice(0, LIST_LIMIT);
      };
      return done(
        command.args.end === 'departure'
          ? { airport: endpoint.icao, runway: endpoint.runway ?? null, sids: group(all.sids) }
          : {
              airport: endpoint.icao,
              runway: endpoint.runway ?? null,
              stars: group(all.stars),
              approaches: group(all.approaches),
            }
      );
    }

    case 'set_procedures': {
      const a = command.args;
      const builder = usePlanBuilderStore.getState();
      const wantsDeparture = a.departure_runway !== undefined || a.sid !== undefined;
      const wantsArrival =
        a.arrival_runway !== undefined || a.star !== undefined || a.approach !== undefined;
      if (wantsDeparture && !builder.departure) return fail('Set the departure airport first.');
      if (wantsArrival && !builder.arrival) return fail('Set the arrival airport first.');
      // Everything is checked against the published list before anything is changed.
      const picks: { kind: 'sid' | 'star' | 'approach'; choice: ProcedureChoice }[] = [];
      const check = async (
        kind: 'sid' | 'star' | 'approach',
        name: string | undefined,
        transition: string | undefined,
        runway: string | undefined
      ): Promise<string | null> => {
        if (name === undefined) return null;
        const end = kind === 'sid' ? builder.departure! : builder.arrival!;
        const all = await ctx.procedures(end.icao);
        const list =
          (kind === 'sid' ? all?.sids : kind === 'star' ? all?.stars : all?.approaches) ?? [];
        const named = list.filter((p) => !p.faaOnly && p.name.toUpperCase() === name);
        if (named.length === 0)
          return `${end.icao} has no ${kind} named ${name}. Use list_procedures.`;
        const onRunway = proceduresForRunway(named, runway);
        if (onRunway.length === 0) return `${name} does not serve runway ${runway}.`;
        if (transition && !onRunway.some((p) => p.transition?.toUpperCase() === transition)) {
          return `${name} has no transition ${transition}.`;
        }
        picks.push({ kind, choice: { name: onRunway[0]!.name, transition: transition ?? null } });
        return null;
      };
      const depRunway = a.departure_runway ?? builder.departure?.runway;
      const arrRunway = a.arrival_runway ?? builder.arrival?.runway;
      const problem =
        (await check('sid', a.sid, a.sid_transition, depRunway)) ??
        (await check('star', a.star, a.star_transition, arrRunway)) ??
        (await check('approach', a.approach, a.approach_transition, arrRunway));
      if (problem) return fail(problem);
      builder.open();
      // The planner fills in the runway's geometry itself once the airport data is in.
      if (a.departure_runway) builder.setRunway('departure', a.departure_runway);
      if (a.arrival_runway) builder.setRunway('arrival', a.arrival_runway);
      for (const pick of picks)
        usePlanBuilderStore.getState().setProcedureChoice(pick.kind, pick.choice);
      await sleep(900);
      await waitFor(() => usePlanBuilderStore.getState().status !== 'resolving', RESOLVE_MS);
      return done(planSummary());
    }

    case 'list_aircraft': {
      const all = await ctx.aircraft();
      const needle = command.args.search?.toUpperCase();
      const matches = needle
        ? all.filter((a) =>
            [a.name, a.icao, a.manufacturer].some((f) => f.toUpperCase().includes(needle))
          )
        : all;
      return done({
        aircraft: matches.slice(0, LIST_LIMIT).map((a) => ({
          name: a.name,
          type: a.icao,
          manufacturer: a.manufacturer,
          helicopter: a.isHelicopter,
          liveries: a.liveries.slice(0, 40).map((l) => l.name),
        })),
        total: matches.length,
      });
    }

    case 'choose_aircraft': {
      const found = findAircraft(await ctx.aircraft(), command.args.name);
      if (typeof found === 'string') return fail(found);
      const launch = useLaunchStore.getState();
      launch.selectAircraft(found);
      const wanted = command.args.livery;
      if (wanted) {
        const livery = found.liveries.find(
          (l) => sameName(l.name, wanted) || sameName(l.displayName, wanted)
        );
        if (!livery) {
          const names = found.liveries.slice(0, 40).map((l) => l.name);
          return fail(
            `${found.name} is selected, but it has no livery "${wanted}". It has: ${names.join(', ')}.`
          );
        }
        launch.setSelectedLivery(livery.name);
      }
      app.setShowLaunchDialog(true);
      return done(flightSummary());
    }

    case 'set_fuel': {
      const launch = useLaunchStore.getState();
      if (!launch.selectedAircraft) return fail('Choose an aircraft first.');
      launch.setAllTanksPercentage(command.args.percent);
      return done(flightSummary());
    }

    case 'set_payload': {
      const launch = useLaunchStore.getState();
      const stations = launch.selectedAircraft?.payloadStations;
      if (!stations) return fail('Choose an aircraft first.');
      const weights = command.args.weights_lbs;
      if (weights.length !== stations.length) {
        return fail(`This aircraft has ${stations.length} payload stations; give one weight each.`);
      }
      const over = weights.findIndex((w, i) => w > stations[i]!.maxWeight);
      if (over >= 0) {
        return fail(`${stations[over]!.name} holds at most ${stations[over]!.maxWeight} lbs.`);
      }
      weights.forEach((w, i) => launch.setPayloadWeight(i, w));
      return done(flightSummary());
    }

    case 'set_weather':
      useLaunchStore.getState().setWeatherPreset(command.args.preset);
      return done(flightSummary());

    case 'set_custom_weather': {
      const { wind, clouds, ...fields } = command.args;
      const bad = clouds?.find((c) => c.tops_ft <= c.base_ft);
      if (bad) return fail('A cloud layer needs its tops above its base.');
      useLaunchStore.getState().updateCustomWeather({
        ...fields,
        ...(wind && {
          wind: wind.map((w) => ({ ...DEFAULT_WIND_LAYER, ...w })),
        }),
        ...(clouds && { clouds }),
      });
      const custom = useLaunchStore.getState().weatherConfig.custom;
      return done({ ...flightSummary(), custom_weather: custom });
    }

    case 'set_time': {
      const launch = useLaunchStore.getState();
      const { hour, use_real_time: real } = command.args;
      if (hour === undefined && real === undefined) return fail('Give hour or use_real_time.');
      if (hour !== undefined) {
        launch.setTimeOfDay(hour);
        launch.setUseRealWorldTime(real ?? false);
      } else if (real !== undefined) {
        launch.setUseRealWorldTime(real);
      }
      return done(flightSummary());
    }

    case 'set_cold_and_dark':
      useLaunchStore.getState().setColdAndDark(command.args.enabled);
      return done(flightSummary());

    case 'show_launch_dialog':
      app.setShowLaunchDialog(true);
      return done({ ...state(), launch_dialog_open: true, still_missing: missingForLaunch() });

    case 'launch_flight': {
      const missing = missingForLaunch();
      if (missing.length > 0)
        return fail(`Not ready to launch. Still missing: ${missing.join(', ')}.`);
      const launch = () => useLaunchStore.getState();
      launch().setLaunchError(null);
      app.requestLaunch();
      const started = await waitFor(
        () => launch().isLaunching || launch().launchError !== null,
        LAUNCH_START_MS
      );
      if (!started) return fail('The Launch dialog did not start the launch.');
      await waitFor(() => !launch().isLaunching, LAUNCH_MS);
      const error = launch().launchError;
      if (error) return fail(`The launch failed: ${error}`);
      return done({ launched: true, ...state() });
    }

    case 'get_aircraft_state': {
      const plane = usePlaneStore.getState();
      const p = plane.state;
      if (!plane.connected || !p)
        return fail('X-Plane is not connected, so there is no live data.');
      return done({
        aircraft: p.aircraftName ?? null,
        type: p.icaoType ?? null,
        tail_number: p.tailNumber ?? null,
        latitude: p.latitude,
        longitude: p.longitude,
        altitude_msl_ft: Math.round(p.altitudeMSL),
        altitude_agl_ft: Math.round(p.altitudeAGL),
        on_ground: p.onGround ?? null,
        heading_true_deg: Math.round(p.heading),
        heading_magnetic_deg:
          p.magneticHeading === undefined ? null : Math.round(p.magneticHeading),
        indicated_airspeed_kt: Math.round(p.indicatedAirspeed),
        true_airspeed_kt: Math.round(p.trueAirspeed),
        groundspeed_kt: Math.round(p.groundspeed),
        mach: Number(p.mach.toFixed(3)),
        vertical_speed_fpm: Math.round(p.verticalSpeed),
        pitch_deg: Number(p.pitch.toFixed(1)),
        roll_deg: Number(p.roll.toFixed(1)),
        wind_direction_deg: Math.round(p.windDirection),
        wind_speed_kt: Math.round(p.windSpeed),
        outside_air_temp_c: Math.round(p.oat),
        fuel_kg: p.fuelKg === undefined ? null : Math.round(p.fuelKg),
        gear_down: p.gearDown,
        flaps: p.flaps,
        parking_brake: p.parkingBrake,
        autopilot: {
          altitude_ft: p.apAltitude ?? null,
          heading_magnetic_deg: p.apHeading ?? null,
          airspeed: p.apAirspeed ?? null,
          airspeed_is_mach: p.apAirspeedIsMach ?? null,
          vertical_speed_fpm: p.apVerticalSpeed ?? null,
        },
        com1_khz: p.com1Frequency ?? null,
        altimeter_inhg: p.baroSettingInHg ?? null,
      });
    }

    case 'start_anywhere': {
      const a = command.args;
      const mode = a.mode ?? 'ground';
      if (mode === 'air' && (a.altitude_ft === undefined || a.speed_kts === undefined)) {
        return fail('An air start needs altitude_ft and speed_kts.');
      }
      if (a.deck_position !== undefined && a.final_approach_nm !== undefined) {
        return fail('Give deck_position or final_approach_nm, not both.');
      }
      const heading = (a.heading_deg ?? 0) % 360;
      app.requestMapCommand({
        kind: 'startPin',
        latitude: a.latitude,
        longitude: a.longitude,
        heading,
      });
      const placed = () => {
        const sp = useAppStore.getState().startPosition;
        return (
          sp?.type === 'custom' &&
          Math.abs(sp.latitude - a.latitude) < 1e-9 &&
          Math.abs(sp.longitude - a.longitude) < 1e-9
        );
      };
      // The map clears the request, removes any earlier pin, then draws the new one: wait for
      // the request to be taken first, or an earlier pin at the same spot would pass for it.
      const taken = await waitFor(
        () => useAppStore.getState().pendingMapCommand === null,
        SELECT_MS
      );
      if (!taken || !(await waitFor(placed, SELECT_MS))) {
        return fail('The map did not take that position.');
      }
      const boat = mode === 'carrier' || mode === 'frigate';
      // The same fields the pin's own options set, one start mode at a time.
      app.setStartPosition({
        ...useAppStore.getState().startPosition!,
        heading,
        customStartMode: mode,
        airAltitudeM: mode === 'air' ? a.altitude_ft! * METERS_PER_FOOT : undefined,
        airSpeedEnum: undefined,
        airSpeedMs: mode === 'air' ? airSpeedToMs(a.speed_kts!, 'kt') : undefined,
        airSpeedUnit: 'kt',
        boatPosition:
          boat && a.final_approach_nm === undefined
            ? (a.deck_position ?? (mode === 'carrier' ? 'catapult_1' : 'deck'))
            : undefined,
        boatApproachNm: boat ? a.final_approach_nm : undefined,
      });
      return done(startSummary());
    }

    case 'get_simbrief_briefing': {
      const ofp = await latestOfp(ctx);
      return typeof ofp === 'string' ? fail(ofp) : done(simbriefBriefing(ofp));
    }

    case 'import_simbrief': {
      const ofp = await latestOfp(ctx);
      if (typeof ofp === 'string') return fail(ofp);
      useFlightPlanStore.getState().loadFromSimbrief(ofp);
      return done({ ...simbriefBriefing(ofp), fms_targets: simbriefSummary().fms_targets });
    }

    case 'send_simbrief_to_fms': {
      const ofp = useFlightPlanStore.getState().simbriefData;
      if (!ofp) return fail('No SimBrief plan is imported. Call import_simbrief first.');
      const targets = useSettingsStore.getState().simbrief.fmsExportTargets;
      if (targets.length === 0) {
        return fail('No FMS folder is set up. The pilot adds one in Settings > SimBrief.');
      }
      const wanted = command.args.target;
      const matching = resolveFmsTargets(ofp, targets).filter(
        (entry) => !wanted || sameName(entry.label, wanted)
      );
      if (matching.length === 0) {
        return fail(
          wanted
            ? `No FMS target is named "${wanted}". The targets are: ${targets.map((t) => t.label).join(', ')}.`
            : 'This SimBrief plan has no file for any of the FMS targets in Settings.'
        );
      }
      const sent = [];
      for (const entry of matching) {
        const result = await sendFmsFile({
          url: entry.url,
          targetDir: entry.folderPath,
          filename: entry.filename,
          format: entry.formatKey,
        });
        sent.push({
          target: entry.label,
          name: entry.filename,
          ...(result.success ? { sent: true } : { sent: false, error: result.error }),
        });
      }
      return done({ sent });
    }

    case 'save_plan_to_xplane': {
      const builder = usePlanBuilderStore.getState();
      if (!builder.departure || !builder.arrival || !builder.result) {
        return fail('The planner has no resolved plan. Call set_route or auto_route first.');
      }
      try {
        const saved = await builder.exportPlan();
        if (!saved) return fail('The plan could not be saved.');
        return done({ saved_as: saved.split(/[\\/]/).pop(), folder: 'Output/FMS plans' });
      } catch (err) {
        return fail(`The plan could not be saved: ${(err as Error).message}`);
      }
    }

    case 'plan_taxi_route': {
      const data = app.selectedAirportData;
      const icao = app.selectedICAO;
      if (!data || !icao) return fail('No airport is open. Call open_airport first.');
      const start = app.startPosition;
      if (start?.type !== 'ramp') {
        return fail('A taxi route runs between a gate and a runway. Choose a gate first.');
      }
      const runwayEnd = data.runways
        .flatMap((r) => r.ends)
        .find((e) => sameName(e.name, command.args.runway));
      if (!runwayEnd) return fail(`${icao} has no runway end ${command.args.runway}.`);
      // The taxi panel sits under the chosen gate on the Start tab and loads the taxiways.
      app.requestAirportTab(icao, 'start');
      if (!(await waitFor(() => useTaxiRouteStore.getState().graph !== null, TAXI_GRAPH_MS))) {
        return fail(`${icao} has no taxiway network in its scenery, so no route can be planned.`);
      }
      // The panel under the gate makes this airport the active one when it shows; when the
      // gate is scrolled or filtered out of the list, do what the panel would.
      const active = () => useTaxiRouteStore.getState().activeTaxiIcao === icao.toUpperCase();
      if (!(await waitFor(active, TAXI_PANEL_MS))) {
        useTaxiRouteStore.getState().setActiveAirport(icao);
      }
      const taxi = useTaxiRouteStore.getState();
      const end = command.args.end ?? 'departure';
      const gate = { lat: start.latitude, lon: start.longitude };
      const result = planGateRoute(
        taxi.graph!,
        data.runways,
        gate,
        runwayEnd.name,
        end,
        taxi.sizeCode
      );
      if (!result)
        return fail(`No taxi route was found between ${start.name.trim()} and ${runwayEnd.name}.`);
      if (taxi.mode !== 'network') taxi.setMode('network');
      if (taxi.direction !== end) taxi.setDirection(end);
      taxi.setAutoRoute(result, runwayEnd.name, 'planned');
      return done(taxiSummary());
    }

    case 'export_taxi_route': {
      const result = await writeFtgRoute();
      if (!result) return fail('There is no taxi route on the map. Call plan_taxi_route first.');
      if (!result.success)
        return fail(`The taxi route could not be written: ${result.error ?? 'unknown error'}`);
      return done({ exported: true, route: taxiSummary() });
    }

    case 'list_flights': {
      const flights = await ctx.flights();
      const limit = command.args.limit ?? FLIGHT_LIST_DEFAULT;
      return done({
        flights: flights.slice(0, limit).map((f) => logbookEntry(f)),
        flights_total: flights.length,
      });
    }

    case 'get_flight': {
      const flight = await ctx.flight(command.args.id);
      if (!flight) return fail('The logbook has no flight with that ID. Use list_flights.');
      return done(logbookEntry(flight, flight.landings));
    }

    case 'show_logbook': {
      const { id } = command.args;
      if (id && !(await ctx.flight(id))) {
        return fail('The logbook has no flight with that ID. Use list_flights.');
      }
      app.openLogbook('flights', id ?? null);
      return done({ logbook_open: true, flight: id ?? null });
    }

    case 'set_map_layers': {
      const a = command.args;
      const map = useMapStore.getState();
      if (a.follow_aircraft === true && !planePositionFrom(usePlaneStore.getState().state)) {
        return fail('X-Plane is not connected, so there is no aircraft to follow.');
      }
      const nav = {
        ...(a.navaids !== undefined && { navaids: a.navaids }),
        ...(a.ils !== undefined && { ils: a.ils }),
        ...(a.airspaces !== undefined && { airspaces: a.airspaces }),
        ...(a.nat_tracks !== undefined && { natTracks: a.nat_tracks }),
      };
      if (Object.keys(nav).length > 0) app.requestMapCommand({ kind: 'navLayers', layers: nav });
      if (a.weather_radar !== undefined) map.setWeatherRadarEnabled(a.weather_radar);
      if (a.satellite_clouds !== undefined) map.setCloudLayerEnabled(a.satellite_clouds);
      if (a.vatsim !== undefined) map.setVatsimEnabled(a.vatsim);
      if (a.ivao !== undefined) map.setIvaoEnabled(a.ivao);
      if (a.sim_traffic !== undefined) map.setSimTrafficEnabled(a.sim_traffic);
      if (a.flight_trail !== undefined) map.setFlightTrailEnabled(a.flight_trail);
      if (a.range_rings !== undefined) map.setRangeRingsEnabled(a.range_rings);
      if (a.follow_aircraft !== undefined) {
        // Following needs the aircraft drawn, as the Track button turns it on.
        if (a.follow_aircraft) map.setShowPlaneTracker(true);
        map.setFollowPlane(a.follow_aircraft);
      }
      await waitFor(() => useAppStore.getState().pendingMapCommand === null, SELECT_MS);
      return done(mapSummary());
    }

    case 'move_map': {
      const a = command.args;
      if (a.to === 'airport') {
        if (!app.selectedICAO) return fail('No airport is open. Call open_airport first.');
        useMapStore.getState().setFollowPlane(false);
        app.requestFrameAirport();
      } else if (a.to === 'plan') {
        if (!useFlightPlanStore.getState().fmsData) {
          return fail('There is no flight plan on the map.');
        }
        useMapStore.getState().setFollowPlane(false);
        app.requestMapCommand({ kind: 'viewPlan' });
      } else if (a.to === 'aircraft') {
        const position = planePositionFrom(usePlaneStore.getState().state);
        if (!position) return fail('X-Plane is not connected, so there is no aircraft to show.');
        useMapStore.getState().setFollowPlane(false);
        app.requestMapCommand({
          kind: 'viewPosition',
          latitude: position.lat,
          longitude: position.lng,
          zoom: a.zoom ?? 12,
        });
      } else {
        if (a.latitude === undefined || a.longitude === undefined) {
          return fail('A position needs latitude and longitude.');
        }
        useMapStore.getState().setFollowPlane(false);
        app.requestMapCommand({
          kind: 'viewPosition',
          latitude: a.latitude,
          longitude: a.longitude,
          zoom: a.zoom ?? 12,
        });
      }
      // The camera takes a moment to arrive; a screenshot taken at once would show it mid-flight.
      await sleep(MAP_MOVE_MS);
      return done({ moved_to: a.to, ...mapSummary() });
    }

    case 'plan_fuel':
      return planFuelForAssistant(ctx);

    case 'get_online_traffic': {
      const { network, icao, limit } = command.args;
      let feed: Awaited<ReturnType<AssistantContext['network']>>;
      try {
        feed = await ctx.network(network);
      } catch {
        return fail(`The ${network === 'vatsim' ? 'VATSIM' : 'IVAO'} feed could not be reached.`);
      }
      const airports = ctx.airports();
      if (icao) {
        return done({ network, ...onlineAtAirport(icao, feed.stations, feed.pilots, airports) });
      }
      return done({
        network,
        pilots_online: feed.pilots.length,
        ...busiestStaffed(feed.stations, feed.pilots, airports, limit ?? ONLINE_LIST_DEFAULT),
      });
    }

    case 'search_online_flights': {
      const { network, ...filter } = command.args;
      let feed: Awaited<ReturnType<AssistantContext['network']>>;
      try {
        feed = await ctx.network(network);
      } catch {
        return fail(`The ${network === 'vatsim' ? 'VATSIM' : 'IVAO'} feed could not be reached.`);
      }
      const answer = searchPilots(feed.pilots, ctx.airports(), filter);
      return answer.error !== undefined ? fail(answer.error) : done({ network, ...answer });
    }

    case 'search_weather': {
      let reports: MetarObservation[];
      try {
        reports = await ctx.weatherScan();
      } catch {
        return fail(WEATHER_UNREACHABLE);
      }
      const answer = searchWeather(reports, ctx.airports(), command.args);
      return answer.error !== undefined ? fail(answer.error) : done(answer);
    }

    case 'suggest_destinations': {
      const args = command.args;
      if (args.min_nm >= args.max_nm) return fail('min_nm must be less than max_nm.');
      const airports = ctx.airports();
      const code =
        args.from ??
        usePlanBuilderStore.getState().departure?.icao ??
        useAppStore.getState().selectedICAO;
      if (!code) return fail('Give from, or open an airport first.');
      const origin = findAirport(airports, code);
      if (!origin) return fail(`No airport ${code} is known.`);
      const conditions = args.conditions ?? [];
      let weatherByIcao: Map<string, WeatherCategory[]> | undefined;
      let staffedPrefixes: Set<string> | undefined;
      try {
        // The weather is read even without a filter, so each idea says what it is like there.
        weatherByIcao = conditionsByAirport(await ctx.weatherScan());
      } catch {
        if (conditions.length > 0) return fail(WEATHER_UNREACHABLE);
      }
      if (args.atc_online_on) {
        try {
          staffedPrefixes = staffedCallsignPrefixes(
            (await ctx.network(args.atc_online_on)).stations
          );
        } catch {
          return fail('The network feed could not be reached, so online ATC is unknown.');
        }
      }
      const routes = findRandomRoutes(
        airports,
        origin,
        {
          minNm: args.min_nm,
          maxNm: args.max_nm,
          category: args.aircraft_class ?? 'jet',
          scope: args.scope ?? 'any',
          customOnly: args.custom_scenery_only ?? false,
          weather: [...conditions],
          atcOnly: !!args.atc_online_on,
        },
        { weatherByIcao, staffedPrefixes },
        args.count ?? DEFAULT_RANDOM_ROUTE_COUNT
      );
      return done(destinationsAnswer(origin, routes));
    }

    case 'list_addons': {
      const { kind, ...filter } = command.args;
      try {
        const rows =
          kind === 'scenery'
            ? sceneryRows(await ctx.addons.scenery())
            : kind === 'aircraft'
              ? aircraftRows(await ctx.addons.aircraft())
              : pluginRows(await ctx.addons.plugins());
        return done(addonAnswer(kind, rows, filter));
      } catch {
        return fail(ADDONS_UNREADABLE);
      }
    }

    case 'check_airport_scenery': {
      const plan = usePlanBuilderStore.getState();
      const asked = command.args.icao
        ? [command.args.icao]
        : [plan.departure?.icao, plan.arrival?.icao, useAppStore.getState().selectedICAO];
      const icaos = [...new Set(asked.filter((icao): icao is string => !!icao))];
      if (icaos.length === 0) return fail('Give an airport, or set a flight plan first.');
      let entries: SceneryEntry[];
      try {
        entries = await ctx.addons.scenery();
      } catch {
        return fail(ADDONS_UNREADABLE);
      }
      return done({
        airports: icaos.map((icao) =>
          sceneryWarningAnswer(icao, airportSceneryWarnings(entries, icao))
        ),
      });
    }

    case 'list_addon_setups':
      return done(setupsAnswer(await ctx.addons.setups()));

    case 'apply_addon_setup': {
      const setup = findSetup(await ctx.addons.setups(), command.args.name);
      if (typeof setup === 'string') return fail(setup);
      try {
        return done({ applied: setup.name, ...applyAnswer(await ctx.addons.apply(setup.id)) });
      } catch {
        return fail(
          'X-Dispatch could not apply that setup. Nothing was changed by half: check the Add-on Manager.'
        );
      }
    }

    case 'restore_addon_setup': {
      if (!(await ctx.addons.setups()).hasPrevious) {
        return fail('No earlier setup is kept, so there is nothing to put back.');
      }
      try {
        return done({ restored: true, ...applyAnswer(await ctx.addons.restorePrevious()) });
      } catch {
        return fail('X-Dispatch could not put the earlier setup back. Check the Add-on Manager.');
      }
    }

    case 'show_addon_manager':
      useAppStore.getState().openAddonManager(command.args.tab ?? null);
      return done({ addon_manager_open: true });

    case 'screenshot':
      // Taken by the main process; it never reaches the window.
      return fail('Not available here.');
  }
}

/**
 * Runs the tool calls an AI assistant sends, in this window, and answers each
 * one. Every call that changes something says so in a notice, so nothing an
 * assistant does goes unseen.
 */
export function useAssistantCommands(ready: boolean): void {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const readyRef = useRef(ready);
  const ctxRef = useRef<AssistantContext | null>(null);

  useEffect(() => {
    readyRef.current = ready;
    ctxRef.current = {
      t,
      airports: () => queryClient.getQueryData(airportsListQuery.queryKey) ?? [],
      aircraft: () => queryClient.fetchQuery({ ...aircraftListQuery, staleTime: 60_000 }),
      navData: () =>
        queryClient.fetchQuery({
          queryKey: ['assistant', 'navDataSources'],
          queryFn: () => window.navAPI.getDataSources(),
          staleTime: 60_000,
        }),
      procedures: (icao) =>
        queryClient.fetchQuery({ ...airportProceduresQuery(icao), staleTime: 60_000 }),
      // Always the latest plan: the pilot may have just generated a new one.
      simbrief: (user) => queryClient.fetchQuery({ ...simbriefLatestQuery(user), staleTime: 0 }),
      flights: () => queryClient.fetchQuery(flightsListQuery),
      flight: (id) => queryClient.fetchQuery(flightDetailQuery(id)),
      windsAloft: (points, timesMs) => queryClient.fetchQuery(windsAloftQuery(points, timesMs)),
      network: async (id) => {
        const vatsim = id === 'vatsim' ? await queryClient.fetchQuery(vatsimDataQuery) : undefined;
        const ivao = id === 'ivao' ? await queryClient.fetchQuery(ivaoDataQuery) : undefined;
        return {
          pilots: networkPilots(id, vatsim, ivao),
          stations: networkStations(id, vatsim, ivao),
        };
      },
      weatherScan: () => queryClient.fetchQuery(weatherScanQuery),
      addons: {
        scenery: () => queryClient.fetchQuery(sceneryListQuery),
        aircraft: () => queryClient.fetchQuery(addonAircraftQuery),
        plugins: () => queryClient.fetchQuery(addonPluginsQuery),
        setups: () => queryClient.fetchQuery(addonProfilesQuery),
        apply: async (id) => {
          try {
            return await applyAddonSetup(id, true);
          } finally {
            invalidateAddons(queryClient);
          }
        },
        restorePrevious: async () => {
          try {
            return await restorePreviousAddonSetup();
          } finally {
            invalidateAddons(queryClient);
          }
        },
      },
    };
  });

  useEffect(() => {
    return window.assistantAPI.onCommand(({ id, command }) => {
      const answer = (outcome: AssistantToolOutcome) =>
        void window.assistantAPI.sendResult(id, outcome);
      const ctx = ctxRef.current;
      if (!readyRef.current || !ctx) {
        answer(fail('X-Dispatch is still loading. Try again in a moment.'));
        return;
      }
      const tool = ASSISTANT_TOOLS.find((entry) => entry.name === command.name);
      if (tool && !tool.readOnly) {
        toast.info(ctx.t('assistant.notice', { action: ctx.t(`assistant.actions.${tool.name}`) }));
      }
      runAssistantCommand(command, ctx).then(answer, (err: unknown) => {
        logger.error(`Assistant command ${command.name} failed`, err);
        answer(fail('X-Dispatch could not do that.'));
      });
    });
  }, []);
}
