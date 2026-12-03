/**
 * The tools an AI assistant may call, and nothing else.
 *
 * This list is the whole surface: a fixed set of intents with validated
 * arguments. No tool takes a file path, a URL, an X-Plane command or dataref,
 * and none reaches Settings, installations or add-on files. Everything here is
 * something the pilot can do in the window, done the same way.
 */
import { z } from 'zod';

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
    kind: z.enum(['runway', 'gate']),
    name: shortName.optional(),
    gate: z.number().int().min(1).max(5000).optional(),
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
  screenshot: z.object({}),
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
    'Runway ends and gates of the open airport. Big airports have hundreds of gates, so filter: fits_size is the aircraft size letter (A smallest to F, e.g. C for an A320 or 737, E for a 777, F for an A380) and returns gates that size or larger, smallest first; use is airline, cargo, general_aviation or military; airline is an ICAO airline code ("BAW"); search matches the gate name. Returns 25 gates unless limit says otherwise, with counts by size and use when there are more. Each gate has a number for choose_start_position.',
    { readOnly: true }
  ),
  tool(
    'choose_start_position',
    'Pick where the flight starts at the open airport: a runway end by name ("27L"), or a gate by the gate number list_start_positions gives, or by its exact name when only one gate has it.'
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
    'Start the flight: launches X-Plane with the chosen airport, start position, aircraft and conditions, or changes the flight when X-Plane is already running. Needs an airport, a start position and an aircraft.'
  ),
  tool(
    'get_aircraft_state',
    'Live data from the running simulator: position, altitude, speeds, heading, vertical speed, fuel, autopilot settings and whether the aircraft is on the ground.',
    { readOnly: true }
  ),
  tool('screenshot', 'A picture of the X-Dispatch window as the pilot sees it.', {
    readOnly: true,
    runsIn: 'main',
  }),
];

export function findTool(name: string): AssistantTool | undefined {
  return ASSISTANT_TOOLS.find((t) => t.name === name);
}

/** What a tool hands back: JSON for the assistant, or the screenshot. */
export type AssistantToolOutcome =
  | { ok: true; data: unknown }
  | { ok: true; image: { base64: string; mimeType: 'image/png' | 'image/jpeg' } }
  | { ok: false; error: string };
