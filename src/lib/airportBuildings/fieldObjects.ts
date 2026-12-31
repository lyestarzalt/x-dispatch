/**
 * What stands on an airfield that no scenery tile places: X-Plane itself puts a model at each
 * windsock, beacon and approach-path light of apt.dat (rows 19, 18 and 21) and at each radio
 * aid of the nav data. The same models are drawn on the map, at the same places.
 */
import { toRadians } from '@/lib/utils/geomath/sphere';
import { KNOTS_PER_MPS, METERS_PER_DEG_LAT, METERS_PER_NM } from '@/lib/utils/units/constants';
import type { Navaid } from '@/types/navigation';
import type { Degrees, Knots, Meters, NauticalMiles, TrueDegrees } from '@/types/units';
import { turned } from './footprint';

export type FieldObjectKind =
  | 'windsock'
  | 'windsockLit'
  | 'beacon'
  | 'beaconSeaport'
  | 'beaconHeliport'
  | 'beaconMilitary'
  | 'papi'
  | 'vasiTricolour'
  | 'runwayGuard'
  | 'approachBar'
  | 'approachFlasher'
  | 'approachSingle'
  | 'calvertOne'
  | 'calvertTwo'
  | 'calvertThree'
  | 'vor'
  | 'ndb'
  | 'localizer'
  | 'glideslope';

export interface FieldObject {
  kind: FieldObjectKind;
  latitude: Degrees;
  longitude: Degrees;
  /** Where its front points, [0, 360); 0 for what looks the same from every side. */
  heading: TrueDegrees;
}

/** Each kind's model, under X-Plane's `Resources/default scenery/sim objects`. */
const MODEL_FILES: Record<FieldObjectKind, string> = {
  windsock: 'landscape/windsock.obj',
  windsockLit: 'landscape/windsock_lit.obj',
  beacon: 'apt_beacons/beacon_airport.obj',
  beaconSeaport: 'apt_beacons/beacon_seaport.obj',
  beaconHeliport: 'apt_beacons/beacon_heliport.obj',
  beaconMilitary: 'apt_beacons/beacon_mil.obj',
  papi: 'apt_lights/slow/VASI_PAPI.obj',
  vasiTricolour: 'apt_lights/slow/VASI3.obj',
  runwayGuard: 'apt_lights/slow/rway_guard.obj',
  approachBar: 'apt_lights/slow/FAA_5C.obj',
  approachFlasher: 'apt_lights/slow/elevated_RAIL_mono.obj',
  approachSingle: 'apt_lights/slow/elevated_ODALS.obj',
  calvertOne: 'apt_lights/slow/calvert_1C.obj',
  calvertTwo: 'apt_lights/slow/calvert_2C.obj',
  calvertThree: 'apt_lights/slow/calvert_3C.obj',
  vor: 'NAVAIDS/VOR.obj',
  ndb: 'NAVAIDS/NDB_1.obj',
  localizer: 'NAVAIDS/ILS.obj',
  glideslope: 'NAVAIDS/glideslope.obj',
};

/** The folder of X-Plane's own models for what it places itself, under the default scenery. */
export const FIELD_MODEL_DIR = 'sim objects';

export function fieldObjectFile(kind: FieldObjectKind): string {
  return MODEL_FILES[kind];
}

/** Kinds an airport has by the hundred, each a few hundred triangles: drawn from close by only. */
export function isNearOnly(kind: FieldObjectKind): boolean {
  return kind === 'runwayGuard' || kind.startsWith('approach') || kind.startsWith('calvert');
}

export function isWindsock(kind: FieldObjectKind): boolean {
  return kind === 'windsock' || kind === 'windsockLit';
}

const BEACON_ROW = '18';
const WINDSOCK_ROW = '19';
const LIGHTING_ROW = '21';
/** apt.dat's beacon codes; 0 is "no beacon". */
const BEACON_KINDS: Record<number, FieldObjectKind> = {
  1: 'beacon',
  2: 'beaconSeaport',
  3: 'beaconHeliport',
  4: 'beaconMilitary',
};
/** Row 21 codes 2 and 3: four PAPI units left or right of the runway. */
const PAPI_CODES = [2, 3];
const VASI_CODE = 1;
const TRICOLOUR_VASI_CODE = 5;
/** Row 21 code 6: the pair of flashing yellow lights beside a runway holding point. */
const RUNWAY_GUARD_CODE = 6;
/**
 * A two-bar VASI: a pair of units at the point apt.dat gives and a second pair further up the
 * runway. The FAA's layout puts the bars 700 ft apart; apt.dat does not say which bar its
 * point is, and it is taken as the nearer one.
 */
const VASI_BARS_APART_M: Meters = 213;
const VASI_UNITS_APART_M: Meters = 5;
/**
 * A PAPI is four units in a row across the approach, 9 m apart (ICAO Annex 14, figure 5-19).
 * apt.dat gives one point for the four; it is taken as the middle of the row.
 */
const PAPI_UNITS = 4;
const PAPI_SPACING_M: Meters = 9;

/**
 * The windsocks, the beacon and the approach-path lights in one airport's apt.dat rows. A row
 * with a number missing is left out.
 */
export function parseFieldObjects(aptText: string): FieldObject[] {
  const found: FieldObject[] = [];
  for (const line of aptText.split(/\r\n|\r|\n/)) {
    const tokens = line.trim().split(/\s+/);
    const row = tokens[0];
    if (row !== BEACON_ROW && row !== WINDSOCK_ROW && row !== LIGHTING_ROW) continue;
    const [latitude, longitude, code, heading] = tokens.slice(1, 5).map(Number);
    if (latitude === undefined || longitude === undefined || code === undefined) continue;
    if (![latitude, longitude, code].every(Number.isFinite)) continue;
    if (row === WINDSOCK_ROW) {
      found.push({
        kind: code === 1 ? 'windsockLit' : 'windsock',
        latitude,
        longitude,
        heading: 0,
      });
      continue;
    }
    if (row === BEACON_ROW) {
      const kind = BEACON_KINDS[code];
      if (kind) found.push({ kind, latitude, longitude, heading: 0 });
      continue;
    }
    if (heading === undefined || !Number.isFinite(heading)) continue;
    if (code === TRICOLOUR_VASI_CODE || code === RUNWAY_GUARD_CODE) {
      const kind = code === RUNWAY_GUARD_CODE ? 'runwayGuard' : 'vasiTricolour';
      found.push({ kind, latitude, longitude, heading });
      continue;
    }
    /** A unit `across` metres right of the point and `along` metres up the approach. */
    const unitAt = (across: Meters, along: Meters): void => {
      const [east, north] = turned([across, -along], heading);
      found.push({
        kind: 'papi',
        latitude: latitude + north / METERS_PER_DEG_LAT,
        longitude: longitude + east / (METERS_PER_DEG_LAT * Math.cos(toRadians(latitude))),
        heading,
      });
    };
    if (code === VASI_CODE) {
      for (const along of [0, VASI_BARS_APART_M]) {
        unitAt(-VASI_UNITS_APART_M / 2, along);
        unitAt(VASI_UNITS_APART_M / 2, along);
      }
      continue;
    }
    if (!PAPI_CODES.includes(code)) continue;
    for (let unit = 0; unit < PAPI_UNITS; unit++) {
      unitAt((unit - (PAPI_UNITS - 1) / 2) * PAPI_SPACING_M, 0);
    }
  }
  return found;
}

/**
 * The centreline of each approach lighting system, by apt.dat's code for a runway end: which
 * model stands at which distance before the threshold. FAA systems (JO 6850.2) have a bar of
 * five lamps every 100 ft (ALSF) or 200 ft (SSALR, MALSR) and then flashers every 200 ft out
 * to 2,400 ft; ODALS is five flashers 300 ft apart; the Calvert system (ICAO Annex 14) has one,
 * two, then three lamps every 30 m, changing each 300 m. The side rows and crossbars of these
 * systems are left out.
 */
const FEET_100_M: Meters = 30.48;
const stations = (first: number, last: number, stepM: Meters): Meters[] =>
  Array.from({ length: last - first + 1 }, (_, i) => (first + i) * stepM);
const SHORT_BARS = stations(1, 7, 2 * FEET_100_M);
const RAIL = stations(8, 12, 2 * FEET_100_M);
const withRail: [FieldObjectKind, Meters[]][] = [
  ['approachBar', SHORT_BARS],
  ['approachFlasher', RAIL],
];
const CALVERT: [FieldObjectKind, Meters[]][] = [
  ['calvertOne', stations(1, 10, 30)],
  ['calvertTwo', stations(11, 20, 30)],
  ['calvertThree', stations(21, 30, 30)],
];
const APPROACH_SYSTEMS: Readonly<Record<number, [FieldObjectKind, Meters[]][]>> = {
  1: [['approachBar', stations(1, 24, FEET_100_M)]],
  2: [['approachBar', stations(1, 24, FEET_100_M)]],
  3: CALVERT,
  4: CALVERT,
  5: withRail,
  6: [['approachBar', SHORT_BARS]],
  7: [['approachBar', SHORT_BARS]],
  8: withRail,
  9: [['approachBar', SHORT_BARS]],
  10: [['approachBar', SHORT_BARS]],
  11: [['approachSingle', stations(1, 5, 3 * FEET_100_M)]],
  12: [['approachFlasher', RAIL]],
};

/**
 * The approach lights that stand before each runway end, from an airport's apt.dat rows. A
 * light that would fall on the pavement before a displaced threshold is set in the runway and
 * has no model.
 */
export function parseApproachLights(aptText: string): FieldObject[] {
  const found: FieldObject[] = [];
  for (const line of aptText.split(/\r\n|\r|\n/)) {
    const tokens = line.trim().split(/\s+/);
    if (tokens[0] !== RUNWAY_ROW) continue;
    const ends = [8, 17].map((at) => ({
      latitude: Number(tokens[at + 1]),
      longitude: Number(tokens[at + 2]),
      displacedM: Number(tokens[at + 3]),
      system: Number(tokens[at + 6]),
    }));
    ends.forEach((end, i) => {
      const other = ends[1 - i];
      const system = APPROACH_SYSTEMS[end.system];
      if (
        !other ||
        !system ||
        ![end, other].every((e) => Number.isFinite(e.latitude + e.longitude))
      )
        return;
      const perDegLon = METERS_PER_DEG_LAT * Math.cos(toRadians(end.latitude));
      const north = (other.latitude - end.latitude) * METERS_PER_DEG_LAT;
      const east = (other.longitude - end.longitude) * perDegLon;
      const lengthM = Math.hypot(north, east);
      if (!(lengthM > 0)) return;
      // The way an aircraft lands on this end: from the lights towards the other end.
      const heading = (Math.atan2(east, north) * 180) / Math.PI;
      for (const [kind, distances] of system) {
        for (const beforeM of distances) {
          // Measured from the landing threshold, which a displacement moves up the runway.
          const outM = beforeM - (Number.isFinite(end.displacedM) ? end.displacedM : 0);
          if (outM <= 0) continue;
          found.push({
            kind,
            latitude: end.latitude - ((north / lengthM) * outM) / METERS_PER_DEG_LAT,
            longitude: end.longitude - ((east / lengthM) * outM) / perDegLon,
            heading: (heading + 360) % 360,
          });
        }
      }
    });
  }
  return found;
}

const RUNWAY_ROW = '100';
/** The radio aids that have a model: the others (markers, DME) are a cabinet at most. */
const NAVAID_KINDS: Partial<Record<Navaid['type'], FieldObjectKind>> = {
  VOR: 'vor',
  VORTAC: 'vor',
  'VOR-DME': 'vor',
  NDB: 'ndb',
  ILS: 'localizer',
  LOC: 'localizer',
  GS: 'glideslope',
};
/** Radio aids this far from the airport's reference point are taken as standing on it. */
export const FIELD_NAVAID_REACH_NM: NauticalMiles = 2;
export const FIELD_NAVAID_TYPES = Object.keys(NAVAID_KINDS) as Navaid['type'][];

/** The radio aids among `navaids` as the models X-Plane stands at them. */
export function navaidFieldObjects(navaids: readonly Navaid[]): FieldObject[] {
  const found: FieldObject[] = [];
  for (const navaid of navaids) {
    const kind = NAVAID_KINDS[navaid.type];
    if (!kind) continue;
    found.push({
      kind,
      latitude: navaid.latitude,
      longitude: navaid.longitude,
      // A localizer's aerials and a glideslope's mast face down their approach.
      heading: kind === 'localizer' || kind === 'glideslope' ? (navaid.bearing ?? 0) : 0,
    });
  }
  return found;
}

/** The dataref that lifts the sock: -90 hanging down the pole, 0 straight out. */
export const WINDSOCK_LIFT_DATAREF = 'sim/graphics/animation/windsock_the';
/** The lifts a windsock is kept at, hanging to straight out; the model has a key every five. */
export const WINDSOCK_LIFTS: readonly Degrees[] = Array.from({ length: 19 }, (_, i) => -90 + 5 * i);
/** A windsock stands straight out from this wind up (FAA AC 150/5345-27: 15 knots). */
export const WINDSOCK_FULL_KT: Knots = 15;

/**
 * Which of `WINDSOCK_LIFTS` a windsock shows in a wind: the lift for its speed, moved a step
 * either way and back as time passes, which is how the model flutters in X-Plane. Calm air
 * hangs still.
 */
export function windsockLiftIndex(speedKt: Knots, timeS: number): number {
  const last = WINDSOCK_LIFTS.length - 1;
  const steady = Math.round(
    (Math.min(Math.max(speedKt, 0), WINDSOCK_FULL_KT) / WINDSOCK_FULL_KT) * last
  );
  if (speedKt < 1) return 0;
  // Two beats that never line up, so the sock does not tick like a clock.
  const beat = Math.sin(timeS * 5.3) + Math.sin(timeS * 3.1);
  const step = beat > 0.9 ? 1 : beat < -0.9 ? -1 : 0;
  return Math.min(Math.max(steady + step, 0), last);
}

/** How far a windsock swings off the wind at a moment, a few degrees either way. */
export function windsockSwing(speedKt: Knots, timeS: number): Degrees {
  if (speedKt < 1) return 0;
  return 4 * Math.sin(timeS * 0.9) + 2 * Math.sin(timeS * 2.3 + 0.6);
}

/** A weather report's wind as its parser gives it (`IWind` of metar-taf-parser). */
export interface ReportedWind {
  /** Where it blows from, true; left out for a variable wind. */
  degrees?: TrueDegrees;
  speed: number;
  /** `KT`, `MPS` or `KM/H`. */
  unit: string;
}

/**
 * The wind a weather report gives, for the windsocks: where it blows from and how hard. A
 * variable wind has no direction, so the socks point as they were drawn; null when the report
 * has no wind.
 */
export function windForSocks(
  reported: ReportedWind | null | undefined
): { from: TrueDegrees; speedKt: Knots } | null {
  if (!reported) return null;
  const perKnot =
    reported.unit === 'MPS'
      ? 1 / KNOTS_PER_MPS
      : reported.unit === 'KM/H'
        ? METERS_PER_NM / 1000
        : 1;
  return { from: reported.degrees ?? 0, speedKt: reported.speed / perKnot };
}
