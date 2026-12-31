/**
 * The tower's strip board: the network pilots coming to an airport and leaving it, each with
 * where it is in its arrival or departure. The networks give no phase, so it is read off the
 * pilot's position, speed and filed airports.
 */
import { bearingDeg, greatCircleNm } from '@/lib/flightplan/builder/geometry';
import { signedAngleDelta } from '@/lib/utils/math';
import type { NetworkPilot } from '@/types/networkTraffic';
import type { Degrees, Knots, Minutes, NauticalMiles, TrueDegrees } from '@/types/units';

/** Arrivals further out than this are not the tower's business yet. */
export const BOARD_ARRIVAL_RANGE_NM: NauticalMiles = 80;
/** A departure stays on the board until it is this far out. */
export const BOARD_DEPARTURE_RANGE_NM: NauticalMiles = 30;
/** On the ground within this range of the airport's middle a pilot is at the airport. */
const AT_AIRPORT_NM: NauticalMiles = 5;
/** Inside this range an arrival lined up with a runway is on its final. */
const FINAL_WITHIN_NM: NauticalMiles = 15;
/** How far off the extended centreline, and off the runway's heading, still counts as lined up. */
const FINAL_OFF_LINE: Degrees = 8;
const FINAL_OFF_HEADING: Degrees = 25;
/** Slower than this an aircraft on the ground is standing; its reported speed is noise. */
const STANDING_BELOW_KT: Knots = 1;
/** Faster than this on the ground is a takeoff or a landing roll, not a taxi. */
const ROLLING_ABOVE_KT: Knots = 40;
/** Under this ground speed an aircraft in the air gives no time to run worth showing. */
const SLOWEST_FOR_TIME_KT: Knots = 50;

export type ArrivalState = 'inbound' | 'final' | 'landing' | 'taxiIn' | 'parked';
export type DepartureState = 'atStand' | 'taxiOut' | 'rolling' | 'airborne';

export interface TowerStrip {
  pilot: NetworkPilot;
  kind: 'arrival' | 'departure';
  state: ArrivalState | DepartureState;
  /** From the airport's middle. */
  distanceNm: NauticalMiles;
  /** Straight to the airport at the present ground speed; null on the ground or when too slow. */
  minutesOut: Minutes | null;
  /** The runway an arrival is lined up with; null when none. */
  runway: string | null;
}

export interface TowerBoard {
  /** Nearest to touchdown first, then those already down. */
  arrivals: TowerStrip[];
  /** Nearest to leaving the ground first, then those already away. */
  departures: TowerStrip[];
}

/** A runway end: its threshold and the true heading landed on it. */
export interface BoardRunwayEnd {
  name: string;
  latitude: Degrees;
  longitude: Degrees;
  headingDeg: TrueDegrees;
}

export interface BoardAirport {
  icao: string;
  latitude: Degrees;
  longitude: Degrees;
  runwayEnds: readonly BoardRunwayEnd[];
}

const ARRIVAL_ORDER: readonly ArrivalState[] = ['landing', 'final', 'inbound', 'taxiIn', 'parked'];
const DEPARTURE_ORDER: readonly DepartureState[] = ['rolling', 'taxiOut', 'atStand', 'airborne'];

/** The runway end an aircraft in the air is lined up with, the nearest when two fit. */
export function linedUpWith(
  pilot: Pick<NetworkPilot, 'latitude' | 'longitude' | 'headingDeg'>,
  ends: readonly BoardRunwayEnd[]
): string | null {
  let best: { name: string; awayNm: NauticalMiles } | null = null;
  for (const end of ends) {
    const awayNm = greatCircleNm(pilot, end);
    if (awayNm > FINAL_WITHIN_NM) continue;
    const offLine = Math.abs(signedAngleDelta(end.headingDeg, bearingDeg(pilot, end)));
    const offHeading = Math.abs(signedAngleDelta(end.headingDeg, pilot.headingDeg));
    if (offLine > FINAL_OFF_LINE || offHeading > FINAL_OFF_HEADING) continue;
    if (!best || awayNm < best.awayNm) best = { name: end.name, awayNm };
  }
  return best?.name ?? null;
}

function groundState(pilot: NetworkPilot, arriving: boolean): ArrivalState | DepartureState {
  if (pilot.groundspeedKts > ROLLING_ABOVE_KT) return arriving ? 'landing' : 'rolling';
  if (pilot.groundspeedKts < STANDING_BELOW_KT) return arriving ? 'parked' : 'atStand';
  return arriving ? 'taxiIn' : 'taxiOut';
}

/**
 * The first point of a filed route, which for a departure is where its SID takes it: the first
 * word that is not `DCT`, a speed and level group or a procedure with the runway in its name.
 */
export function firstRouteFix(route: string): string | null {
  for (const word of route.toUpperCase().split(/\s+/)) {
    const name = word.split('/')[0] ?? '';
    if (!name || name === 'DCT' || name === 'SID' || /^[NKM]\d{3,4}[FASM]\d{3,4}$/.test(name)) {
      continue;
    }
    return name;
  }
  return null;
}

/** One pilot's strip at an airport; null when the pilot is not that airport's traffic now. */
export function towerStrip(pilot: NetworkPilot, airport: BoardAirport): TowerStrip | null {
  const plan = pilot.flightPlan;
  if (!plan) return null;
  const leaves = plan.departure === airport.icao;
  const comes = plan.arrival === airport.icao;
  if (!leaves && !comes) return null;
  const distanceNm = greatCircleNm(pilot, airport);
  const strip = (
    kind: TowerStrip['kind'],
    state: TowerStrip['state'],
    runway: string | null = null
  ): TowerStrip => ({
    pilot,
    kind,
    state,
    distanceNm,
    minutesOut:
      kind === 'arrival' && !pilot.onGround && pilot.groundspeedKts >= SLOWEST_FOR_TIME_KT
        ? (Math.round((distanceNm / pilot.groundspeedKts) * 60) as Minutes)
        : null,
    runway,
  });

  if (pilot.onGround) {
    if (distanceNm > AT_AIRPORT_NM) return null;
    // A circuit, filed from and to the airport, is a departure while it is on the ground.
    return leaves
      ? strip('departure', groundState(pilot, false))
      : strip('arrival', groundState(pilot, true));
  }
  if (comes && distanceNm <= BOARD_ARRIVAL_RANGE_NM) {
    // In the air on a circuit: it left a moment ago and is coming back.
    const runway = linedUpWith(pilot, airport.runwayEnds);
    return strip('arrival', runway ? 'final' : 'inbound', runway);
  }
  if (leaves && distanceNm <= BOARD_DEPARTURE_RANGE_NM) return strip('departure', 'airborne');
  return null;
}

/** The airport's strip board from every pilot on the network. */
export function towerBoard(pilots: readonly NetworkPilot[], airport: BoardAirport): TowerBoard {
  const arrivals: TowerStrip[] = [];
  const departures: TowerStrip[] = [];
  for (const pilot of pilots) {
    const strip = towerStrip(pilot, airport);
    if (strip) (strip.kind === 'arrival' ? arrivals : departures).push(strip);
  }
  const by =
    (order: readonly string[]) =>
    (a: TowerStrip, b: TowerStrip): number =>
      order.indexOf(a.state) - order.indexOf(b.state) ||
      a.distanceNm - b.distanceNm ||
      a.pilot.callsign.localeCompare(b.pilot.callsign);
  return {
    arrivals: arrivals.sort(by(ARRIVAL_ORDER)),
    departures: departures.sort(by(DEPARTURE_ORDER)),
  };
}
