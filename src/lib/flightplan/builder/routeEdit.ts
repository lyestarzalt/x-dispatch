/**
 * Editing the route text from the map: put a point into the plan on the leg it lies nearest,
 * add it at the end, or take a waypoint out. The route stays text the pilot can read and
 * retype, so an edit inside an airway names the fixes around it and keeps the airway on
 * either side (`A L1 D` with a point between B and C becomes `A L1 B POINT C L1 D`).
 */
import { type LatLon, greatCircleNm } from './geometry';
import { splitSpeedLevel } from './routeTokens';

/** A waypoint of the resolved route, with the airway it is reached by. */
export interface RouteWaypoint extends LatLon {
  id: string;
  via?: string;
}

/** A place as a route token the resolver reads back to within about ten metres. */
export function coordinateToken(point: LatLon): string {
  return `${point.latitude.toFixed(4)}/${point.longitude.toFixed(4)}`;
}

const DIRECT_VIAS = new Set(['DRCT', 'DCT', 'DIRECT', 'ADEP', 'ADES', '']);

/** True when the waypoint is reached along an airway. */
function onAirway(
  waypoint: RouteWaypoint | undefined
): waypoint is RouteWaypoint & { via: string } {
  return !!waypoint?.via && !DIRECT_VIAS.has(waypoint.via.toUpperCase());
}

/** The fix a token names, without a filed speed and level. */
function tokenIdent(raw: string): string {
  const upper = raw.toUpperCase();
  return splitSpeedLevel(upper)?.text ?? upper;
}

/**
 * The route's tokens and, for each, the enroute waypoint it names, walking both in order;
 * -1 for an airway, DCT or a token the route did not use.
 */
export function alignRouteTokens(
  routeText: string,
  enroute: readonly { id: string }[]
): { tokens: string[]; named: number[] } {
  const tokens = routeText.trim().split(/\s+/).filter(Boolean);
  const named: number[] = [];
  let from = 0;
  for (const raw of tokens) {
    const ident = tokenIdent(raw);
    const index = enroute.findIndex((w, i) => i >= from && w.id.toUpperCase() === ident);
    named.push(index);
    if (index >= 0) from = index + 1;
  }
  return { tokens, named };
}

/**
 * Makes sure the waypoint is named by a token of its own, splitting the airway it lies
 * inside, and returns the index of that token; -1 when the route cannot name it.
 */
function nameWaypoint(
  aligned: { tokens: string[]; named: number[] },
  enroute: readonly RouteWaypoint[],
  waypointIndex: number
): number {
  const { tokens, named } = aligned;
  const at = named.indexOf(waypointIndex);
  if (at >= 0) return at;
  const target = enroute[waypointIndex];
  if (!onAirway(target)) return -1;
  let before = -1;
  let after = -1;
  named.forEach((index, i) => {
    if (index < 0) return;
    if (index < waypointIndex) before = i;
    else if (after < 0 && index > waypointIndex) after = i;
  });
  if (before < 0 || after !== before + 2) return -1;
  const airway = tokens[before + 1]!;
  if (airway.toUpperCase() !== target.via.toUpperCase()) return -1;
  tokens.splice(after, 0, target.id, airway);
  named.splice(after, 0, waypointIndex, -1);
  return after;
}

/** The route text with `token` added as its last point. */
export function appendToRoute(routeText: string, token: string): string {
  const text = routeText.trim();
  return text ? `${text} ${token}` : token;
}

/**
 * The leg a point belongs on: the one it lengthens least. Legs run departure, each enroute
 * waypoint, arrival; the result is the index of the enroute waypoint the leg ends at, which
 * is `enroute.length` for the leg into the arrival.
 */
export function nearestLeg(
  departure: LatLon,
  enroute: readonly LatLon[],
  arrival: LatLon,
  point: LatLon
): number {
  const path = [departure, ...enroute, arrival];
  let best = 0;
  let bestExtra = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const extra = greatCircleNm(a, point) + greatCircleNm(point, b) - greatCircleNm(a, b);
    if (extra < bestExtra) {
      bestExtra = extra;
      best = i;
    }
  }
  return best;
}

/**
 * The route text with `token` put on the leg that ends at enroute waypoint `legEnd` (the
 * value `nearestLeg` gives). Null when the route's own text cannot name the fixes around it.
 */
export function insertIntoRoute(
  routeText: string,
  enroute: readonly RouteWaypoint[],
  legEnd: number,
  token: string
): string | null {
  if (legEnd <= 0) return [token, routeText.trim()].filter(Boolean).join(' ');
  if (legEnd >= enroute.length) return appendToRoute(routeText, token);
  const aligned = alignRouteTokens(routeText, enroute);
  const next = enroute[legEnd]!;
  if (onAirway(next)) {
    // The leg is a stretch of an airway: both of its ends become named fixes.
    const startAt = nameWaypoint(aligned, enroute, legEnd - 1);
    if (startAt < 0) return null;
    const endAt = nameWaypoint(aligned, enroute, legEnd);
    if (endAt < 0) return null;
    // Between the two there is now only the airway's name; the point takes its place.
    aligned.tokens.splice(startAt + 1, endAt - startAt - 1, token);
    return aligned.tokens.join(' ');
  }
  const endAt = aligned.named.indexOf(legEnd);
  if (endAt < 0) return null;
  aligned.tokens.splice(endAt, 0, token);
  return aligned.tokens.join(' ');
}

/**
 * The route text without enroute waypoint `waypointIndex`: the fixes before and after it are
 * joined direct, and an airway it was on is kept up to the fix before and from the fix after.
 * Null when the route's own text cannot name it.
 */
export function removeFromRoute(
  routeText: string,
  enroute: readonly RouteWaypoint[],
  waypointIndex: number
): string | null {
  const target = enroute[waypointIndex];
  if (!target) return null;
  const aligned = alignRouteTokens(routeText, enroute);
  // Name the neighbours first where they sit inside an airway, so the airway survives up to
  // them; then the waypoint itself.
  if (
    onAirway(target) &&
    waypointIndex > 0 &&
    nameWaypoint(aligned, enroute, waypointIndex - 1) < 0
  ) {
    return null;
  }
  if (
    onAirway(enroute[waypointIndex + 1]) &&
    nameWaypoint(aligned, enroute, waypointIndex + 1) < 0
  ) {
    return null;
  }
  const at = nameWaypoint(aligned, enroute, waypointIndex);
  if (at < 0) return null;
  const { tokens, named } = aligned;
  // With it go the airway into it and the airway out of it: each ended or began here.
  const dropBefore = at > 0 && named[at - 1]! < 0 && onAirway(target) ? 1 : 0;
  const dropAfter =
    at + 1 < tokens.length && named[at + 1]! < 0 && onAirway(enroute[waypointIndex + 1]) ? 1 : 0;
  tokens.splice(at - dropBefore, 1 + dropBefore + dropAfter);
  return tokens.join(' ');
}
