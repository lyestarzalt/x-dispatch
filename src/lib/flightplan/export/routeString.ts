import { NAT_TRACK_RE } from '@/lib/flightplan/builder/routeTokens';
import type { FMSFlightPlan, FMSWaypoint } from '@/types/fms';
import type { Feet } from '@/types/units';

export interface RouteStringOptions {
  /**
   * `generic` writes the words SID and STAR where the procedures go, as the Rotate,
   * JARDesign and IXEG FMS expect; `named` writes the chosen procedure and, after
   * it, its transition.
   */
  procedures: 'generic' | 'named';
  /** Write the departure runway as its own token after the airport (corte.in). */
  departureRunway?: boolean;
  /** Keep a DCT before the destination when no STAR is written. */
  finalDct?: boolean;
  /** Append the cruise level as FLnnn. */
  flightLevelFt?: Feet | null;
}

function isAirway(wp: FMSWaypoint): boolean {
  const via = wp.via;
  // The sim knows airways, not the day's NAT tracks: a track leg is a direct leg.
  return via !== 'DRCT' && via !== 'ADEP' && via !== 'ADES' && !NAT_TRACK_RE.test(via);
}

function bareRunway(runway: string | undefined): string | undefined {
  return runway?.toUpperCase().replace(/^RW/, '') || undefined;
}

/**
 * The legs between the airports as fix, connector, fix, connector, fix: the
 * connector is the airway name or DCT. Legs on one airway collapse to the exit
 * fix. Empty without an enroute fix.
 */
function enrouteTokens(plan: FMSFlightPlan): string[] {
  const enroute = plan.waypoints.slice(1, -1);
  const items: string[] = [];
  let lastAirway = '';
  enroute.forEach((wp, i) => {
    // The first leg leaves the airport, so it is direct whatever the fix's own leg says.
    const airway = i > 0 && isAirway(wp) ? wp.via : '';
    if (i === 0) {
      items.push(wp.id);
    } else if (!airway) {
      items.push('DCT', wp.id);
    } else if (airway === lastAirway) {
      items[items.length - 1] = wp.id;
    } else {
      items.push(airway, wp.id);
    }
    lastAirway = airway;
  });
  return items;
}

/**
 * The plan as one ICAO-style route line: `EDDM SID INPUD Y102 UPALA M726 LASTO DCT
 * ABGUS STAR EDDH`. A direct leg gets DCT except next to a procedure, which the
 * FMS joins itself. The waypoints are the airports and the enroute fixes between
 * the procedures.
 */
export function routeString(plan: FMSFlightPlan, options: RouteStringOptions): string {
  const generic = options.procedures === 'generic';
  const sid = generic ? undefined : plan.departure.sid;
  const star = generic ? undefined : plan.arrival.star;
  const hasSid = generic || !!sid;
  const hasStar = generic || !!star;

  const departure = plan.waypoints[0];
  const destination = plan.waypoints[plan.waypoints.length - 1];
  if (!departure || !destination || departure === destination) return '';
  const items: string[] = [departure.id];
  const runway = options.departureRunway ? bareRunway(plan.departure.runway) : undefined;
  if (runway) items.push(runway);
  const sidAt = items.length;

  const enroute = enrouteTokens(plan);
  if (enroute.length > 0) {
    if (!hasSid) items.push('DCT');
    items.push(...enroute);
    if (!hasStar && options.finalDct) items.push('DCT');
  } else if (!hasSid && !hasStar) {
    items.push('DCT');
  }

  if (generic) {
    items.splice(sidAt, 0, 'SID');
  } else if (sid) {
    const transition = plan.departure.sidTransition;
    const next = items[sidAt];
    items.splice(sidAt, 0, ...(transition && transition !== next ? [sid, transition] : [sid]));
  }
  if (generic) {
    items.push('STAR');
  } else if (star) {
    items.push(star);
    if (plan.arrival.starTransition) items.push(plan.arrival.starTransition);
  }
  items.push(destination.id);
  if (options.flightLevelFt != null) items.push(`FL${Math.floor(options.flightLevelFt / 100)}`);

  return items.filter((item, i) => item && item !== items[i - 1]).join(' ');
}

/** A runway in GTN notation: a bare number gets an O for "only", so 23 is 23O and 26L stays. */
function gtnRunway(runway: string | undefined): string | undefined {
  const bare = bareRunway(runway);
  if (!bare) return undefined;
  return /[LCR]$/.test(bare) ? bare : `${bare}O`;
}

function dotted(name: string, transition: string | undefined): string {
  return transition ? `${name}.${transition}` : name;
}

/**
 * The plan in the Garmin GTN's flight plan notation, as the Reality XP GTN and
 * the trainer read it: `FPN/RI:DA:EDDM:D:INPUD1N:R:26L:F:INPUD.Y102.UPALA:F:ABGUS
 * :AA:EDDH:A:RARUP1A.RARUP(23O):AP:I23`. Airways join fixes with dots, direct legs
 * with `:F:`.
 */
export function garminGfp(plan: FMSFlightPlan): string {
  const { departure, arrival } = plan;
  const enroute = enrouteTokens(plan)
    .map((token, i) => (i % 2 === 0 ? token : token === 'DCT' ? ':F:' : `.${token}.`))
    .join('');

  const departureRunway = gtnRunway(departure.runway);
  let out = departure.sid
    ? `FPN/RI:DA:${departure.icao}:D:${dotted(departure.sid, departure.sidTransition)}` +
      (departureRunway ? `:R:${departureRunway}` : '')
    : `FPN/RI:F:${departure.icao}`;
  if (enroute) out += `:F:${enroute}`;

  if (arrival.star || arrival.approach) {
    out += `:AA:${arrival.icao}`;
    if (arrival.star) {
      const runway = gtnRunway(arrival.runway);
      out += `:A:${dotted(arrival.star, arrival.starTransition)}${runway ? `(${runway})` : ''}`;
    }
    if (arrival.approach) out += `:AP:${dotted(arrival.approach, arrival.approachTransition)}`;
  } else {
    out += `:F:${arrival.icao}`;
  }
  return out.toUpperCase();
}
