import { normalizeRunwayName } from '@/lib/flightplan/builder/runways';
import { routeString } from '@/lib/flightplan/export/routeString';
import { isRecord } from '@/lib/utils/typeGuards';
import { isValidICAO } from '@/lib/utils/validation';
import type { FMSFlightPlan } from '@/types/fms';
import type { SimBriefFetchResult } from '@/types/simbrief';
import type { Feet, Milliseconds } from '@/types/units';
import {
  type DispatchOptions,
  dispatchOptionFields,
  validateDispatchOptions,
} from './dispatchOptions';
import { type OfpHttpResult, parseOfpResponse, text } from './ofp';

/**
 * Generating an OFP on the pilot's SimBrief account from a plan built in the planner
 * (SimBrief API v2, `POST /plan/generate`). Shared by the renderer, which builds the request,
 * and the main process, which checks it again and sends it. No Electron or DOM here.
 *
 * SimBrief's terms for this call: one generation per click on a Generate button, never
 * automatic and never repeated on failure, and the OFP is shown only to the pilot who made it.
 */

export const SIMBRIEF_GENERATE_URL = 'https://api.simbrief.com/v2/plan/generate';
/** The signed-in pilot's latest OFP. */
export const SIMBRIEF_LATEST_URL = 'https://api.simbrief.com/v2/flightplans/latest';

export interface GenerateOfpRequest {
  /** ICAO codes of the two airports. */
  origin: string;
  destination: string;
  /** A SimBrief aircraft type code; the planner sends the ICAO type designator. */
  aircraftType: string;
  /** The route between the airports, without them. Empty lets SimBrief find one. */
  route: string;
  /** The cruise level; null lets SimBrief pick the optimum. */
  cruiseAltitudeFt: Feet | null;
  /** Runway idents without a prefix (`22R`); omitted lets SimBrief pick by wind. */
  originRunway?: string;
  destinationRunway?: string;
  alternate?: string;
  /** Planned takeoff, epoch milliseconds; null leaves SimBrief's default of 30 minutes from now. */
  takeoffTimeMs: Milliseconds | null;
  units: 'kgs' | 'lbs';
  /** One of the aircraft's cruise profiles (`CI`, `M78`, `LRC`); omitted is the type's default. */
  cruiseProfile?: string;
  /** With the `CI` profile only; omitted lets SimBrief choose. */
  costIndex?: number;
  /** Omitted is SimBrief's random load. */
  passengers?: number;
  /** Freight in `units`; omitted is none. */
  cargo?: number;
  /** Identity, fuel policy, profiles and briefing package choices; each left out is SimBrief's. */
  options?: DispatchOptions;
}

const RUNWAY_RE = /^\d{2}[LCR]?$/;
/** Fixes, airways, procedures, coordinates and speed/level groups: no other characters occur. */
const ROUTE_RE = /^[A-Z0-9/ .-]{0,3000}$/;
const AIRCRAFT_RE = /^[A-Z0-9_-]{2,24}$/;
const CRUISE_PROFILE_RE = /^[A-Z0-9/. -]{1,24}$/;

/** The request as main accepts it from the window, or null when any part is malformed. */
export function validateGenerateRequest(raw: unknown): GenerateOfpRequest | null {
  if (!isRecord(raw)) return null;
  const { origin, destination, aircraftType, route, cruiseAltitudeFt, takeoffTimeMs, units } = raw;
  if (typeof origin !== 'string' || !isValidICAO(origin)) return null;
  if (typeof destination !== 'string' || !isValidICAO(destination)) return null;
  if (typeof aircraftType !== 'string' || !AIRCRAFT_RE.test(aircraftType)) return null;
  if (typeof route !== 'string' || !ROUTE_RE.test(route)) return null;
  if (units !== 'kgs' && units !== 'lbs') return null;
  if (
    cruiseAltitudeFt !== null &&
    (typeof cruiseAltitudeFt !== 'number' || !(cruiseAltitudeFt > 0 && cruiseAltitudeFt <= 60_000))
  ) {
    return null;
  }
  if (takeoffTimeMs !== null && (typeof takeoffTimeMs !== 'number' || !(takeoffTimeMs > 0))) {
    return null;
  }
  const runway = (value: unknown): string | undefined | null =>
    value === undefined
      ? undefined
      : typeof value === 'string' && RUNWAY_RE.test(value)
        ? value
        : null;
  const originRunway = runway(raw.originRunway);
  const destinationRunway = runway(raw.destinationRunway);
  if (originRunway === null || destinationRunway === null) return null;
  const { alternate } = raw;
  if (alternate !== undefined && (typeof alternate !== 'string' || !isValidICAO(alternate))) {
    return null;
  }
  const { cruiseProfile } = raw;
  if (
    cruiseProfile !== undefined &&
    (typeof cruiseProfile !== 'string' || !CRUISE_PROFILE_RE.test(cruiseProfile))
  ) {
    return null;
  }
  const whole = (value: unknown, max: number): number | undefined | null =>
    value === undefined
      ? undefined
      : typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
        ? value
        : null;
  const costIndex = whole(raw.costIndex, 9999);
  const passengers = whole(raw.passengers, 1000);
  const cargo = whole(raw.cargo, 1_000_000);
  if (costIndex === null || passengers === null || cargo === null) return null;
  const options = validateDispatchOptions(raw.options);
  if (options === null) return null;
  return {
    origin,
    destination,
    aircraftType,
    route,
    cruiseAltitudeFt,
    originRunway,
    destinationRunway,
    alternate,
    takeoffTimeMs,
    units,
    ...(cruiseProfile !== undefined && { cruiseProfile }),
    ...(costIndex !== undefined && { costIndex }),
    ...(passengers !== undefined && { passengers }),
    ...(cargo !== undefined && { cargo }),
    ...(Object.keys(options).length > 0 && { options }),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');

/** A departure time the way SimBrief reads it, in UTC: `29 Aug 2024 - 03:15`. */
export function simbriefDate(ms: Milliseconds): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} - ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** The form SimBrief is sent. Anything left out is SimBrief's own default. */
export function buildGenerateForm(request: GenerateOfpRequest): Record<string, string> {
  const form: Record<string, string> = {
    orig: request.origin,
    dest: request.destination,
    type: request.aircraftType,
    units: request.units.toUpperCase(),
  };
  if (request.route) form.route = request.route;
  if (request.cruiseAltitudeFt !== null) form.fl = String(Math.round(request.cruiseAltitudeFt));
  if (request.originRunway) form.origrwy = request.originRunway;
  if (request.destinationRunway) form.destrwy = request.destinationRunway;
  if (request.alternate) form.altn_1_id = request.alternate;
  if (request.takeoffTimeMs !== null) form.date = simbriefDate(request.takeoffTimeMs);
  if (request.cruiseProfile) form.cruisemode = request.cruiseProfile;
  if (request.costIndex !== undefined) form.cruisesub = String(request.costIndex);
  if (request.passengers !== undefined) form.pax = String(request.passengers);
  if (request.cargo !== undefined) form.cargo = String(request.cargo);
  // The named fields above win over an option of the same name; there is none today.
  return { ...dispatchOptionFields(request.options ?? {}), ...form };
}

/** The reason SimBrief gives in an error body, wherever it put it. */
function apiErrorText(raw: unknown): string {
  if (!isRecord(raw)) return '';
  const fetchStatus = isRecord(raw.fetch) ? text(raw.fetch.status) : '';
  const nested = isRecord(raw.error) ? text(raw.error.message) : text(raw.error);
  const found = fetchStatus || nested || text(raw.message) || text(raw.detail) || text(raw.status);
  return found.replace(/^error:\s*/i, '').slice(0, 300);
}

/**
 * The answer to a generation: the OFP on success, `not_signed_in` when SimBrief refused the
 * token, otherwise `generate_failed` with SimBrief's own reason (unknown aircraft type,
 * route not found), which the pilot is shown.
 */
export function parseGenerateResponse(result: OfpHttpResult): SimBriefFetchResult {
  if (result.statusCode === 401) {
    return { success: false, code: 'not_signed_in', error: 'SimBrief refused the sign-in' };
  }
  const parsed = parseOfpResponse(result);
  if (parsed.success || parsed.code === 'network') return parsed;
  let raw: unknown = null;
  try {
    raw = JSON.parse(result.data ?? '');
  } catch {
    // Not JSON: the HTTP status is all there is.
  }
  const reason = apiErrorText(raw) || result.error || parsed.error;
  return { success: false, code: 'generate_failed', error: reason };
}

/**
 * The request for a plan from the planner. `plan` is the route plan (`planForRoute`): the
 * airports, the enroute fixes and the chosen procedures by name. The route is written the
 * ICAO way, with the SID and STAR named, and without the two airports.
 */
export function generateRequestForPlan(
  plan: FMSFlightPlan,
  options: {
    aircraftType: string;
    cruiseAltitudeFt: Feet | null;
    alternate?: string;
    takeoffTimeMs: Milliseconds | null;
    units: GenerateOfpRequest['units'];
  }
): GenerateOfpRequest {
  const line = routeString(plan, { procedures: 'named' });
  // The line starts and ends with the airports, which SimBrief takes separately.
  const route = line.split(' ').slice(1, -1).join(' ');
  return {
    origin: plan.departure.icao.toUpperCase(),
    destination: plan.arrival.icao.toUpperCase(),
    aircraftType: options.aircraftType.toUpperCase(),
    // Two airports with nothing between them is no route yet: SimBrief finds one, where a
    // bare DCT would file the flight direct.
    route: route === 'DCT' ? '' : route,
    cruiseAltitudeFt: options.cruiseAltitudeFt,
    originRunway: normalizeRunwayName(plan.departure.runway),
    destinationRunway: normalizeRunwayName(plan.arrival.runway),
    alternate: options.alternate?.toUpperCase(),
    takeoffTimeMs: options.takeoffTimeMs,
    units: options.units,
  };
}

/** The answer to a signed-in fetch of the latest OFP: as the fetcher's, plus a refused token. */
export function parseSignedInResponse(result: OfpHttpResult): SimBriefFetchResult {
  if (result.statusCode === 401) {
    return { success: false, code: 'not_signed_in', error: 'SimBrief refused the sign-in' };
  }
  const parsed = parseOfpResponse(result);
  // A pilot who has never generated a plan gets a 404 or 400 with no OFP in it.
  if (!parsed.success && parsed.code === 'bad_response' && result.statusCode === 404) {
    return { success: false, code: 'no_plan', error: parsed.error };
  }
  return parsed;
}
