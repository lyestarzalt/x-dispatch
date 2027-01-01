/**
 * The tools an AI assistant may call, and nothing else.
 *
 * This list is the whole surface: a fixed set of intents with validated
 * arguments. No tool takes a file path, a URL, an X-Plane command or dataref,
 * and none reaches Settings or installs, deletes, renames or reorders an add-on.
 * Add-ons are read by name, and the one change offered is switching to a setup
 * the pilot saved, which the app can put back (owner, 2027-01-01). Everything
 * here is something the pilot can do in the window, done the same way.
 */
import { z } from 'zod';
import { ADDON_MANAGER_TABS } from '@/lib/nativeShell/appUrl';
import { ADDON_KINDS } from './addons';
import { WEATHER_CONDITIONS } from './weather';

/** X-Plane airport IDs: ICAO codes and the longer IDs custom scenery uses. */
const icao = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,7}$/, 'An airport ID is 2 to 7 letters or digits');

/** Names typed by the assistant (aircraft, livery, gate): short, no control characters. */
const shortName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\u0000-\u001f]*$/, 'No control characters');

/** A filed route: fixes, airways, DCT, lat/lon fixes. */
const routeText = z
  .string()
  .trim()
  .max(1000)
  .regex(/^[A-Za-z0-9/ .-]*$/, 'A route is fixes and airways separated by spaces');

/** A runway end as filed: "27", "09L". */
const runway = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{1,2}[LRCW]?$/, 'A runway is one or two digits and an optional L, R or C');

/** A SID, STAR, approach or transition identifier from the nav data. */
const procedureName = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,12}$/, 'A procedure name is letters, digits and dashes');

/** A logbook entry's ID, as list_flights gives it. */
const flightId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'A flight ID comes from list_flights');

export const WEATHER_PRESET_IDS = [
  'real',
  'clear',
  'cloudy',
  'rainy',
  'stormy',
  'snowy',
  'foggy',
] as const;

const schemas = {
  get_state: z.object({}),
  search_airports: z.object({ query: shortName }),
  get_airport_info: z.object({}),
  open_airport: z.object({
    icao,
    tab: z.enum(['info', 'start', 'proc']).optional(),
  }),
  list_start_positions: z.object({
    search: shortName.optional(),
    fits_size: z.enum(['A', 'B', 'C', 'D', 'E', 'F']).optional(),
    use: z.enum(['airline', 'cargo', 'general_aviation', 'military']).optional(),
    airline: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{2,4}$/, 'An airline code is 2 to 4 letters or digits')
      .optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  choose_start_position: z.object({
    kind: z.enum(['runway', 'gate', 'helipad']),
    name: shortName.optional(),
    gate: z.number().int().min(1).max(5000).optional(),
    helipad: z.number().int().min(1).max(500).optional(),
    final_approach_nm: z.number().min(1).max(20).optional(),
  }),
  start_anywhere: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    heading_deg: z.number().min(0).max(360).optional(),
    mode: z.enum(['ground', 'air', 'carrier', 'frigate']).optional(),
    altitude_ft: z.number().min(500).max(45000).optional(),
    speed_kts: z.number().min(20).max(1000).optional(),
    deck_position: z
      .enum(['catapult_1', 'catapult_2', 'catapult_3', 'catapult_4', 'deck'])
      .optional(),
    final_approach_nm: z.number().min(0.5).max(10).optional(),
  }),
  set_route: z.object({
    from: icao.optional(),
    to: icao.optional(),
    route: routeText.optional(),
    cruise_altitude_ft: z.number().int().min(0).max(60000).optional(),
  }),
  auto_route: z.object({}),
  list_procedures: z.object({ end: z.enum(['departure', 'arrival']) }),
  set_procedures: z.object({
    departure_runway: runway.optional(),
    sid: procedureName.optional(),
    sid_transition: procedureName.optional(),
    arrival_runway: runway.optional(),
    star: procedureName.optional(),
    star_transition: procedureName.optional(),
    approach: procedureName.optional(),
    approach_transition: procedureName.optional(),
  }),
  list_aircraft: z.object({ search: shortName.optional() }),
  choose_aircraft: z.object({ name: shortName, livery: shortName.optional() }),
  set_fuel: z.object({ percent: z.number().min(0).max(100) }),
  set_payload: z.object({ weights_lbs: z.array(z.number().min(0).max(1_000_000)).max(40) }),
  set_weather: z.object({ preset: z.enum(WEATHER_PRESET_IDS) }),
  set_custom_weather: z.object({
    visibility_km: z.number().min(0).max(160).optional(),
    precipitation: z.number().min(0).max(1).optional(),
    temperature_c: z.number().min(-80).max(60).optional(),
    altimeter_hpa: z.number().min(870).max(1085).optional(),
    wind: z
      .array(
        z.object({
          altitude_ft: z.number().min(0).max(50000),
          direction_deg: z.number().min(0).max(360),
          speed_kts: z.number().min(0).max(200),
          gust_kts: z.number().min(0).max(50).optional(),
          turbulence: z.number().min(0).max(1).optional(),
        })
      )
      .max(13)
      .optional(),
    clouds: z
      .array(
        z.object({
          type: z.enum(['cirrus', 'stratus', 'cumulus', 'cumulonimbus']),
          cover: z.number().min(0).max(1),
          base_ft: z.number().min(0).max(60000),
          tops_ft: z.number().min(0).max(60000),
        })
      )
      .max(3)
      .optional(),
  }),
  set_time: z.object({
    use_real_time: z.boolean().optional(),
    hour: z.number().min(0).max(24).optional(),
  }),
  set_cold_and_dark: z.object({ enabled: z.boolean() }),
  show_launch_dialog: z.object({}),
  launch_flight: z.object({}),
  get_aircraft_state: z.object({}),
  get_weather_report: z.object({ icao }),
  get_simbrief_briefing: z.object({}),
  import_simbrief: z.object({}),
  send_simbrief_to_fms: z.object({ target: shortName.optional() }),
  save_plan_to_xplane: z.object({}),
  plan_taxi_route: z.object({ runway, end: z.enum(['departure', 'arrival']).optional() }),
  export_taxi_route: z.object({}),
  list_flights: z.object({ limit: z.number().int().min(1).max(50).optional() }),
  get_flight: z.object({ id: flightId }),
  show_logbook: z.object({ id: flightId.optional() }),
  set_map_layers: z.object({
    navaids: z.boolean().optional(),
    ils: z.boolean().optional(),
    airspaces: z.boolean().optional(),
    nat_tracks: z.boolean().optional(),
    weather_radar: z.boolean().optional(),
    satellite_clouds: z.boolean().optional(),
    vatsim: z.boolean().optional(),
    ivao: z.boolean().optional(),
    sim_traffic: z.boolean().optional(),
    flight_trail: z.boolean().optional(),
    range_rings: z.boolean().optional(),
    follow_aircraft: z.boolean().optional(),
  }),
  move_map: z.object({
    to: z.enum(['airport', 'plan', 'aircraft', 'position']),
    latitude: z.number().min(-85).max(85).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    zoom: z.number().min(1).max(19).optional(),
  }),
  screenshot: z.object({}),
  plan_fuel: z.object({}),
  get_online_traffic: z.object({
    network: z.enum(['vatsim', 'ivao']),
    icao: icao.optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  search_online_flights: z.object({
    network: z.enum(['vatsim', 'ivao']),
    callsign: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{1,10}$/, 'A callsign is letters, digits and dashes')
      .optional(),
    aircraft: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{2,4}$/, 'An aircraft type is 2 to 4 letters or digits')
      .optional(),
    from: icao.optional(),
    to: icao.optional(),
    near: icao.optional(),
    within_nm: z.number().min(1).max(2000).optional(),
    on_ground: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  search_weather: z.object({
    conditions: z.array(z.enum(WEATHER_CONDITIONS)).max(11).optional(),
    near: icao.optional(),
    within_nm: z.number().min(1).max(5000).optional(),
    region: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,2}$/, 'A region is the first one or two letters of its airport codes')
      .optional(),
    max_visibility_m: z.number().min(0).max(10000).optional(),
    max_ceiling_ft: z.number().min(0).max(30000).optional(),
    min_gust_kt: z.number().min(1).max(150).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  suggest_destinations: z.object({
    from: icao.optional(),
    min_nm: z.number().min(0).max(10000),
    max_nm: z.number().min(10).max(12000),
    aircraft_class: z.enum(['jet', 'turboprop', 'prop']).optional(),
    scope: z.enum(['any', 'domestic', 'international']).optional(),
    conditions: z.array(z.enum(WEATHER_CONDITIONS)).max(11).optional(),
    atc_online_on: z.enum(['vatsim', 'ivao']).optional(),
    custom_scenery_only: z.boolean().optional(),
    count: z.number().int().min(1).max(20).optional(),
  }),
  list_addons: z.object({
    kind: z.enum(ADDON_KINDS),
    search: shortName.optional(),
    state: z.enum(['enabled', 'disabled']).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  }),
  check_airport_scenery: z.object({ icao: icao.optional() }),
  list_addon_setups: z.object({}),
  apply_addon_setup: z.object({ name: shortName }),
  restore_addon_setup: z.object({}),
  show_addon_manager: z.object({ tab: z.enum(ADDON_MANAGER_TABS).optional() }),
} as const;

export type AssistantToolName = keyof typeof schemas;
export type AssistantToolArgs<N extends AssistantToolName> = z.infer<(typeof schemas)[N]>;

/** A tool call as the window receives it: the name with its validated arguments. */
export type AssistantCommand = {
  [N in AssistantToolName]: { name: N; args: AssistantToolArgs<N> };
}[AssistantToolName];

export interface AssistantTool {
  name: AssistantToolName;
  description: string;
  schema: z.ZodObject;
  /** True when the tool only reads; told to the client so it can skip its own confirmation. */
  readOnly: boolean;
  /** `main` tools never reach the window (the screenshot). */
  runsIn: 'window' | 'main';
}

function tool(
  name: AssistantToolName,
  description: string,
  opts: { readOnly?: boolean; runsIn?: 'window' | 'main' } = {}
): AssistantTool {
  return {
    name,
    description,
    schema: schemas[name],
    readOnly: opts.readOnly ?? false,
    runsIn: opts.runsIn ?? 'window',
  };
}

export const ASSISTANT_TOOLS: readonly AssistantTool[] = [
  tool(
    'get_state',
    'What X-Dispatch shows now: the open airport, the chosen start position, the flight plan draft with the warnings the planner shows for it, the aircraft, fuel, weather and time set for the next flight, the navigation data cycle (AIRAC) in use, and whether X-Plane is connected. Call this first.',
    { readOnly: true }
  ),
  tool(
    'search_airports',
    'Find airports by ID or name ("heathrow", "EGL"). Returns the best matches with their IDs.',
    { readOnly: true }
  ),
  tool(
    'open_airport',
    'Open an airport on the map and in the side panel. Returns its runways and how many gates it has.'
  ),
  tool(
    'get_airport_info',
    'Everything the app shows for the open airport: elevation, runways with length, width and surface, radio frequencies, transition altitude and other published data, and the current METAR and TAF.',
    { readOnly: true }
  ),
  tool('get_weather_report', 'The current METAR and TAF for any airport, without opening it.', {
    readOnly: true,
  }),
  tool(
    'list_start_positions',
    'Runway ends, helipads and gates of the open airport. Big airports have hundreds of gates, so filter: fits_size is the aircraft size letter (A smallest to F, e.g. C for an A320 or 737, E for a 777, F for an A380) and returns gates that size or larger, smallest first; use is airline, cargo, general_aviation or military; airline is an ICAO airline code ("BAW"); search matches the gate name. Returns 25 gates unless limit says otherwise, with counts by size and use when there are more. Each gate and helipad has a number for choose_start_position.',
    { readOnly: true }
  ),
  tool(
    'choose_start_position',
    'Pick where the flight starts at the open airport: a runway end by name ("27L"), a gate by the gate number list_start_positions gives (or by its exact name when only one gate has it), or a helipad by its number or name. For a runway, final_approach_nm starts the flight in the air on final, that many miles out.'
  ),
  tool(
    'start_anywhere',
    'Start at any point on Earth instead of an airport position: drops the start pin at the coordinates. mode is ground (default), air (needs altitude_ft and speed_kts), or carrier / frigate, which put a ship there (deck_position to start on deck or a catapult, or final_approach_nm to start on approach to it). heading_deg is true.'
  ),
  tool(
    'set_route',
    'Open the flight planner and fill it: departure, arrival, the route as filed ("SUGOL UL620 KEKIX") and the cruise altitude in feet. Fields left out stay as they are. The answer lists route_problems: fixes and airways the navigation data does not have or cannot join, exactly as the planner shows them. Fix those or use auto_route.'
  ),
  tool(
    'auto_route',
    'Ask the planner for an airway route between the departure and arrival already set.'
  ),
  tool(
    'list_procedures',
    'SIDs (departure) or STARs and approaches (arrival) published for the airport in the flight plan, with their runways and transitions.',
    { readOnly: true }
  ),
  tool(
    'set_procedures',
    'Choose the departure runway and SID, and the arrival runway, STAR and approach, by the names list_procedures gives. Changing a runway clears the procedures of that end.'
  ),
  tool(
    'list_aircraft',
    'Aircraft installed in X-Plane with their liveries. Optional search text.',
    { readOnly: true }
  ),
  tool(
    'choose_aircraft',
    'Select an installed aircraft by name, and optionally one of its liveries, for the next flight.'
  ),
  tool('set_fuel', 'Fill every tank of the selected aircraft to this percentage.'),
  tool(
    'set_payload',
    'Payload in pounds for each station of the selected aircraft, in the order get_state lists them.'
  ),
  tool(
    'set_weather',
    'Weather for the next flight: "real" for live weather, or a preset (clear, cloudy, rainy, stormy, snowy, foggy).'
  ),
  tool(
    'set_custom_weather',
    'Custom weather for the next flight: visibility, precipitation (0 to 1), temperature, altimeter, wind layers and up to three cloud layers. Fields left out stay as they are; a wind or cloud list replaces the old one.'
  ),
  tool(
    'set_time',
    'Time of day for the next flight: use_real_time, or hour as local time (14.5 is 14:30).'
  ),
  tool('set_cold_and_dark', 'Start with engines off and the aircraft unpowered, or ready to fly.'),
  tool(
    'show_launch_dialog',
    'Open the Launch dialog with everything set so far, for the pilot to check.'
  ),
  tool(
    'launch_flight',
    'Start the flight: launches X-Plane with the chosen airport, start position, aircraft and conditions, or changes the flight when X-Plane is already running. Needs a start position (at an airport, or from start_anywhere) and an aircraft.'
  ),
  tool(
    'get_aircraft_state',
    'Live data from the running simulator: position, altitude, speeds, heading, vertical speed, fuel, autopilot settings and whether the aircraft is on the ground.',
    { readOnly: true }
  ),
  tool(
    'get_simbrief_briefing',
    "The latest flight plan from the pilot's SimBrief account (the account is set in Settings): flight number, aircraft, route, levels and step climbs, times, fuel and weights with their unit, alternate, planned runways and the METARs. Changes nothing in the app.",
    { readOnly: true }
  ),
  tool(
    'import_simbrief',
    'Load the latest SimBrief flight plan into X-Dispatch: draws the route on the map and shows it in the flight plan bar, as the Import button does. Returns the same briefing as get_simbrief_briefing.'
  ),
  tool(
    'send_simbrief_to_fms',
    'Send the imported SimBrief plan to the aircraft FMS folders the pilot set up in Settings ("Send to FMS"). With no target, sends to all of them; target is one by its label. Call import_simbrief first.'
  ),
  tool(
    'save_plan_to_xplane',
    'Save the plan in the flight planner as an .fms file in X-Plane\'s "Output/FMS plans", where the aircraft FMS loads it from. The planner needs a departure, an arrival and a route that resolved.'
  ),
  tool(
    'plan_taxi_route',
    'Plan the taxi route at the open airport between the chosen gate and a runway: end is departure (gate to the runway, the default) or arrival (runway to the gate). Draws it on the map and returns the taxiways in order and the distance. Needs a gate as the start position.'
  ),
  tool(
    'export_taxi_route',
    'Write the taxi route on the map for the Follow the Greens plugin, as the export button does.'
  ),
  tool(
    'list_flights',
    'The logbook: recorded flights, newest first, each with airports, aircraft, times, distance and its last landing (touchdown rate, g, rating). 10 unless limit says otherwise.',
    { readOnly: true }
  ),
  tool(
    'get_flight',
    'One logbook flight by ID with the full report of every landing: touchdown rate, g, pitch, flare, float, bounces, runway, distance past the threshold and centreline offset.',
    { readOnly: true }
  ),
  tool('show_logbook', 'Open the logbook in the window, on one flight when id is given.'),
  tool(
    'set_map_layers',
    'Switch map layers on or off: navaids, ils, airspaces, nat_tracks, weather_radar, satellite_clouds, vatsim, ivao, sim_traffic, flight_trail, range_rings, and follow_aircraft (the map follows the aircraft in the running sim). Layers left out stay as they are. get_state lists what is on.'
  ),
  tool(
    'move_map',
    'Move the map view before a screenshot: to the open airport, to the whole flight plan, to the aircraft in the running sim, or to a position (latitude, longitude and optional zoom, 1 the world to 19 a single stand).'
  ),
  tool('screenshot', 'A picture of the X-Dispatch window as the pilot sees it.', {
    readOnly: true,
    runsIn: 'main',
  }),
  tool(
    'plan_fuel',
    "Fuel and time for the route in the flight planner, as the planner's own fuel panel works it out: taxi, trip, contingency, alternate, final reserve and block fuel in pounds, the trip time, and the zero fuel, takeoff and landing weights against the aircraft's limits. Uses the forecast winds aloft when the pilot has them on. set_fuel_percent is the figure to give set_fuel to load the block fuel. Needs a resolved route with a cruise altitude and an aircraft X-Dispatch has performance figures for; it never guesses.",
    { readOnly: true }
  ),
  tool(
    'get_online_traffic',
    'Who is online on VATSIM or IVAO right now. With icao: the controller and ATIS positions staffed at that airport with their frequencies and the ATIS text, and how many pilots filed it as departure or arrival. Without icao: the staffed airports with the most traffic (15 unless limit says otherwise), to pick somewhere with ATC.',
    { readOnly: true }
  ),
  tool(
    'search_online_flights',
    'Search the flights online on VATSIM or IVAO right now. Every condition given must hold: callsign is the start of the callsign ("BAW" finds every Speedbird, "BAW117" one flight), aircraft is the filed type ("A320"), from and to are the filed airports, near with within_nm (50 unless given) finds flights around an airport, nearest first, and on_ground tells parked and taxiing from airborne. Each flight comes with its position, altitude, speed and filed route ends. Pilots are known by callsign only. 25 unless limit says otherwise.',
    { readOnly: true }
  ),
  tool(
    'search_weather',
    'Search the current METAR of every reporting airport in the world. conditions is any of snow, freezing, fog, lowVisibility, lowCeiling, heavyPrecipitation, thunderstorm, severe, dustSand, strongWind, clear. Narrow it with near and within_nm (200 unless given), region (the start of the airport codes: "EG" United Kingdom, "LF" France, "K" contiguous US), max_visibility_m, max_ceiling_ft and min_gust_kt. Returns the raw METAR of each, nearest first with near, else lowest visibility first. 20 unless limit says otherwise.',
    { readOnly: true }
  ),
  tool(
    'suggest_destinations',
    "Airports to fly to from an airport (the plan's departure or the open airport unless from is given), between min_nm and max_nm away. Narrow it by the weather there now (conditions, as in search_weather), by a controller online there (atc_online_on), by country (scope domestic or international) and by the pilot's own add-on scenery (custom_scenery_only). aircraft_class is jet (default; paved runways only), turboprop or prop. Picks at random among the matches, so a second call gives other ideas; 5 unless count says otherwise.",
    { readOnly: true }
  ),
  tool(
    'list_addons',
    "The pilot's installed scenery packs, aircraft or plugins, by name, with whether each is enabled. Scenery comes in the order X-Plane loads it and says when a pack is missing a library. Filter with search and state; 40 unless limit says otherwise.",
    { readOnly: true }
  ),
  tool(
    'check_airport_scenery',
    'What the installed scenery means for an airport before a flight: a pack made for it that is switched off, a pack whose libraries are missing, or several packs that hold it. Without icao it checks the departure and arrival of the flight plan and the open airport. An empty list means nothing is wrong.',
    { readOnly: true }
  ),
  tool(
    'list_addon_setups',
    'The add-on setups the pilot saved in the Add-on Manager (it calls them profiles): each names which scenery, plugins, scripts and aircraft are on.',
    { readOnly: true }
  ),
  tool(
    'apply_addon_setup',
    'Switch to one of the saved add-on setups by name: enables and disables add-ons as that setup says. The setup in force before is kept and restore_addon_setup puts it back. Ask the pilot first unless they asked for it.'
  ),
  tool(
    'restore_addon_setup',
    'Put back the add-on setup that was in force before the last apply_addon_setup.'
  ),
  tool('show_addon_manager', 'Open the Add-on Manager in the window, on a tab when one is given.'),
];

export function findTool(name: string): AssistantTool | undefined {
  return ASSISTANT_TOOLS.find((t) => t.name === name);
}

/** What a tool hands back: JSON for the assistant, or the screenshot. */
export type AssistantToolOutcome =
  | { ok: true; data: unknown }
  | { ok: true; image: { base64: string; mimeType: 'image/png' | 'image/jpeg' } }
  | { ok: false; error: string };
