/**
 * Step climbs: changes of cruise level along the route. They are filed the ICAO way, in the
 * route itself, as a speed and level group after the fix the change starts at
 * (`SFD/N0450F360`), so a pasted route brings its steps and a saved or shared plan keeps them.
 */
import { FEET_PER_METER } from '@/lib/utils/units/constants';
import type { Feet, Knots } from '@/types/units';
import { splitSpeedLevel, tokenizeRoute } from './routeTokens';

/** A level change as the route files it: the fix it starts at and the new level. */
export interface RouteStep {
  fix: string;
  altitudeFt: Feet;
}

/** A level change placed on the plan's waypoints. */
export interface PlanStep {
  /** Index into the plan's waypoints of the fix the change starts at. */
  waypointIndex: number;
  altitudeFt: Feet;
  /** Which of the route's filed steps this is, by its place in `routeSteps`. */
  routeIndex?: number;
}

/** What became of a filed step: flown, on a fix the plan does not have, or left out. */
export type StepStatus = 'flown' | 'notOnRoute' | 'notFlown';

/**
 * The status of each of the route's `count` filed steps. `located` are the steps placed on
 * the plan, `ignored` the indexes into `located` the vertical profile left out.
 */
export function stepStatuses(
  count: number,
  located: readonly PlanStep[],
  ignored: readonly number[]
): StepStatus[] {
  const statuses: StepStatus[] = new Array<StepStatus>(count).fill('notOnRoute');
  located.forEach((step, i) => {
    if (step.routeIndex === undefined || step.routeIndex >= count) return;
    statuses[step.routeIndex] = ignored.includes(i) ? 'notFlown' : 'flown';
  });
  return statuses;
}

/** F350 and A045 are hundreds of feet; S1130 and M0840 are tens of metres. */
function levelFeet(level: string): Feet | null {
  const value = Number(level.slice(1));
  if (!Number.isFinite(value)) return null;
  const unit = level[0];
  if (unit === 'F' || unit === 'A') return (value * 100) as Feet;
  if (unit === 'S' || unit === 'M') return Math.round(value * 10 * FEET_PER_METER) as Feet;
  return null;
}

/** The level changes filed in the route text, in route order. */
export function routeSteps(routeText: string): RouteStep[] {
  const steps: RouteStep[] = [];
  for (const raw of tokenizeRoute(routeText)) {
    const split = splitSpeedLevel(raw);
    if (!split?.level) continue;
    const altitudeFt = levelFeet(split.level);
    if (altitudeFt !== null && altitudeFt > 0) steps.push({ fix: split.text, altitudeFt });
  }
  return steps;
}

/** The group filed after a fix: `N0452F360`, or the level alone without a speed. */
export function stepNote(altitudeFt: Feet, cruiseSpeedKt: Knots | null): string {
  const level = `F${String(Math.round(altitudeFt / 100)).padStart(3, '0')}`;
  if (cruiseSpeedKt === null || !(cruiseSpeedKt > 0)) return level;
  return `N${String(Math.round(cruiseSpeedKt)).padStart(4, '0')}${level}`;
}

/**
 * Each filed step on the plan's waypoints: at the first waypoint of that name after the step
 * before it. A step whose fix the plan does not have is left out.
 */
export function locateRouteSteps(
  waypointIds: readonly string[],
  steps: readonly RouteStep[]
): PlanStep[] {
  const located: PlanStep[] = [];
  let from = 0;
  steps.forEach((step, routeIndex) => {
    const index = waypointIds.indexOf(step.fix, from);
    if (index < 0) return;
    located.push({ waypointIndex: index, altitudeFt: step.altitudeFt, routeIndex });
    from = index + 1;
  });
  return located;
}

/**
 * Gives the waypoints after each step its level, up to the next step: the altitudes a saved
 * plan file carries. The first and last waypoints, the airports, are left alone.
 */
export function applyStepAltitudes(
  waypoints: { id: string; altitude: number }[],
  steps: readonly RouteStep[]
): void {
  const located = locateRouteSteps(
    waypoints.map((w) => w.id),
    steps
  );
  located.forEach((step, i) => {
    const until = located[i + 1]?.waypointIndex ?? waypoints.length - 2;
    for (let j = step.waypointIndex + 1; j <= Math.min(until, waypoints.length - 2); j++) {
      waypoints[j]!.altitude = step.altitudeFt;
    }
  });
}

/** The route text without its `routeIndex`-th filed step; the fix stays. */
export function removeRouteStep(routeText: string, routeIndex: number): string {
  let seen = -1;
  return routeText
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const split = splitSpeedLevel(raw.toUpperCase());
      if (!split?.level || levelFeet(split.level) === null) return raw;
      seen += 1;
      return seen === routeIndex ? raw.slice(0, raw.indexOf('/')) : raw;
    })
    .join(' ');
}

const isFixToken = (via: string | undefined) => via !== undefined;

/**
 * The route text with the level change at one enroute waypoint set to `note`, or taken off
 * with null. `enroute` is the resolved route's own waypoints in order, each with the airway it
 * is reached by. A fix the route names gets the note; a fix inside an airway is named by
 * splitting the airway at it (`A L1 B` becomes `A L1 X/F360 L1 B`). Null when the waypoint
 * cannot be named in this route.
 */
export function setRouteStep(
  routeText: string,
  enroute: readonly { id: string; via?: string }[],
  waypointIndex: number,
  note: string | null
): string | null {
  const target = enroute[waypointIndex];
  if (!target) return null;
  const tokens = routeText.trim().split(/\s+/).filter(Boolean);
  // Which waypoint each token names, walking both in order; -1 for airways and DCT.
  const named: number[] = [];
  let from = 0;
  for (const raw of tokens) {
    const text = (splitSpeedLevel(raw.toUpperCase())?.text ?? raw).toUpperCase();
    const index = enroute.findIndex((w, i) => i >= from && w.id.toUpperCase() === text);
    named.push(index);
    if (index >= 0) from = index + 1;
  }
  const withNote = (ident: string) => (note ? `${ident}/${note}` : ident);

  const at = named.indexOf(waypointIndex);
  if (at >= 0) {
    const raw = tokens[at]!;
    const ident = splitSpeedLevel(raw.toUpperCase()) ? raw.slice(0, raw.indexOf('/')) : raw;
    tokens[at] = withNote(ident);
    return tokens.join(' ');
  }
  if (note === null || !isFixToken(target.via)) return null;

  // Inside an airway: between the named fix before it and the one after, on that airway.
  let before = -1;
  let after = -1;
  named.forEach((index, i) => {
    if (index < 0) return;
    if (index < waypointIndex) before = i;
    else if (after < 0 && index > waypointIndex) after = i;
  });
  if (before < 0 || after !== before + 2) return null;
  const airway = tokens[before + 1]!;
  if (airway.toUpperCase() !== target.via!.toUpperCase()) return null;
  tokens.splice(after, 0, withNote(target.id), airway);
  return tokens.join(' ');
}
