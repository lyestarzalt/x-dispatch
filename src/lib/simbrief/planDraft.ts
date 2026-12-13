/**
 * A SimBrief OFP as a planner draft, so the pilot can change the route SimBrief filed: drop a
 * fix to meet a SID or STAR, pick another procedure. The planner then resolves it against
 * X-Plane's data and draws it like a typed route.
 */
import type { FiledProcedures, FmsDraft } from '@/lib/flightplan/builder/fmsDraft';
import { tokenizeRoute } from '@/lib/flightplan/builder/routeTokens';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import type { SimBriefAirport, SimBriefOFP } from '@/types/simbrief';
import { primaryAlternate } from './ofp';

const DIRECT = 'DCT';

function endpoint(
  airport: SimBriefAirport,
  nameOf: (icao: string) => string | undefined,
  runway?: string
): PlanEndpoint | null {
  const latitude = parseFloat(airport.pos_lat);
  const longitude = parseFloat(airport.pos_long);
  if (!airport.icao_code || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const point: PlanEndpoint = {
    icao: airport.icao_code,
    name: nameOf(airport.icao_code),
    latitude,
    longitude,
  };
  if (runway) point.runway = runway;
  return point;
}

/**
 * The enroute part of the route. The Navigraph route writes an oceanic track out as its
 * coordinates, which stay right however old the OFP is; the filed route names the track
 * (`NATJ`), which the planner would look up in today's tracks.
 */
function routeText(ofp: SimBriefOFP): string {
  const { general, origin, destination } = ofp;
  let tokens = tokenizeRoute(general.route_navigraph || general.route);
  const first = new Set([DIRECT, origin.icao_code, general.sid_ident].filter(Boolean));
  const last = new Set([DIRECT, destination.icao_code, general.star_ident].filter(Boolean));
  while (tokens.length > 0 && first.has(tokens[0]!)) tokens = tokens.slice(1);
  while (tokens.length > 0 && last.has(tokens[tokens.length - 1]!)) tokens = tokens.slice(0, -1);
  return tokens.length > 0 ? tokens.join(' ') : DIRECT;
}

/** Null when either airport has no position; the planner cannot start without both. */
export function draftFromOfp(
  ofp: SimBriefOFP,
  nameOf: (icao: string) => string | undefined
): FmsDraft | null {
  const { general } = ofp;
  const departure = endpoint(ofp.origin, nameOf, ofp.origin.plan_rwy);
  const arrival = endpoint(ofp.destination, nameOf, ofp.destination.plan_rwy);
  if (!departure || !arrival) return null;
  const alternateAirport = primaryAlternate(ofp);
  const filed: FiledProcedures = {};
  if (general.sid_ident) {
    filed.sid = { name: general.sid_ident, transition: general.sid_trans || undefined };
  }
  if (general.star_ident) {
    filed.star = { name: general.star_ident, transition: general.star_trans || undefined };
  }
  const cruise = parseInt(general.initial_altitude, 10);
  return {
    departure,
    arrival,
    alternate: alternateAirport ? endpoint(alternateAirport, nameOf) : null,
    routeText: routeText(ofp),
    cruiseAltitudeFt: cruise > 0 ? cruise : null,
    filed,
  };
}
