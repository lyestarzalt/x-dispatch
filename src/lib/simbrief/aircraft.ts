import { isRecord } from '@/lib/utils/typeGuards';
import type { Feet, Kilograms, Pounds } from '@/types/units';
import { text } from './ofp';

/**
 * The aircraft types SimBrief can plan (`GET /v2/airframes`, public, about 230 types). The
 * dispatch form picks from this list, so a flight is never sent with a type SimBrief does
 * not know, and the form can show the type's own cruise profiles and limits.
 */

export const SIMBRIEF_AIRCRAFT_URL = 'https://api.simbrief.com/v2/airframes';
export const SIMBRIEF_USER_AIRFRAMES_URL = 'https://api.simbrief.com/v2/airframes/user/mine';

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * One configuration of a type: SimBrief's default, one shared for a simulator add-on
 * ("ToLiss (X-Plane) - CFM56-5B4"), or one the pilot saved on their account.
 */
export interface SimbriefAirframe {
  /** What `type` is sent as for this airframe. */
  id: string;
  /** The type it configures, a `SimbriefAircraft.id`. */
  baseType: string;
  name: string;
  engines: string;
  registration: string;
  /** SimBrief's note on it, usually the add-on it matches. */
  comments: string;
  maxPassengers: number;
  /** Made for an X-Plane add-on, going by its note. */
  xplane: boolean;
  /** Saved on the signed-in pilot's own account. */
  own: boolean;
}

export interface SimbriefAircraft {
  /** What `type` is sent as. Usually the ICAO designator; differs for variants (`B738` twice). */
  id: string;
  icao: string;
  name: string;
  engines: string;
  maxPassengers: number;
  mtowLbs: Pounds;
  mtowKgs: Kilograms;
  ceilingFt: Feet;
  /** Cruise profiles the type accepts (`CI`, `M78`, `LRC`); the first choice is `defaultCruise`. */
  cruiseProfiles: string[];
  defaultCruise: string;
  climbProfiles: string[];
  descentProfiles: string[];
  /** Settings the takeoff and landing calculators accept for the type. */
  takeoffFlaps: string[];
  takeoffThrust: string[];
  landingFlaps: string[];
  landingBrakes: string[];
  /** The highest cost index, 0 when the type has no cost index profile. */
  maxCostIndex: number;
  /** Share of SimBrief's flights flown with the type, percent; orders the list. */
  popularity: number;
  /** Shared airframes of the type besides the default, X-Plane ones first. */
  airframes: SimbriefAirframe[];
}

function parseAirframe(item: unknown, own: boolean): SimbriefAirframe | null {
  if (!isRecord(item)) return null;
  const id = text(item.airframe_internal_id);
  const baseType = text(item.airframe_base_type) || text(item.airframe_icao);
  if (!id || !baseType) return null;
  const comments = text(item.airframe_comments);
  return {
    id,
    baseType,
    name: text(item.airframe_name) || baseType,
    engines: text(item.airframe_engines),
    registration: text(item.airframe_registration),
    comments,
    maxPassengers: num(item.airframe_passengers),
    xplane: /x-?plane|\bxp\d*\b/i.test(comments),
    own,
  };
}

/**
 * The signed-in pilot's saved airframes (`GET /v2/airframes/user/mine`). The answer is read
 * wherever it holds airframe records: as a list, or as a list under one of its keys.
 */
export function parseUserAirframes(body: string | null): SimbriefAirframe[] {
  let raw: unknown;
  try {
    raw = JSON.parse(body ?? '');
  } catch {
    return [];
  }
  const lists: unknown[] = Array.isArray(raw)
    ? [raw]
    : isRecord(raw)
      ? Object.values(raw).filter(Array.isArray)
      : [];
  return lists
    .flatMap((list) => (list as unknown[]).map((item) => parseAirframe(item, true)))
    .filter((a): a is SimbriefAirframe => a !== null);
}

/** The list out of SimBrief's answer, most flown first; empty when it is not that answer. */
export function parseSimbriefAircraft(body: string | null): SimbriefAircraft[] {
  let raw: unknown;
  try {
    raw = JSON.parse(body ?? '');
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const list: SimbriefAircraft[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = text(item.aircraft_id);
    const icao = text(item.aircraft_icao);
    if (!id || !icao) continue;
    const strings = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string') : [];
    const cruiseProfiles = strings(item.aircraft_profiles_cruise);
    list.push({
      id,
      icao,
      name: text(item.aircraft_name) || icao,
      engines: text(item.aircraft_engines),
      maxPassengers: num(item.aircraft_passengers),
      mtowLbs: num(item.aircraft_mtow_lbs),
      mtowKgs: num(item.aircraft_mtow_kgs),
      ceilingFt: num(item.aircraft_ceiling),
      cruiseProfiles,
      defaultCruise: text(item.aircraft_default_cruise) || cruiseProfiles[0] || '',
      climbProfiles: strings(item.aircraft_profiles_climb),
      descentProfiles: strings(item.aircraft_profiles_descent),
      takeoffFlaps: strings(item.aircraft_profiles_takeoff_flaps),
      takeoffThrust: strings(item.aircraft_profiles_takeoff_thrust),
      landingFlaps: strings(item.aircraft_profiles_landing_flaps),
      landingBrakes: strings(item.aircraft_profiles_landing_brakes),
      maxCostIndex: num(item.aircraft_max_costindex),
      popularity: num(item.stats_popularity),
      airframes: (Array.isArray(item.airframes) ? item.airframes : [])
        .map((a) => parseAirframe(a, false))
        // The default airframe is the type itself.
        .filter((a): a is SimbriefAirframe => a !== null && a.id !== id)
        .sort((a, b) => Number(b.xplane) - Number(a.xplane)),
    });
  }
  return list.sort((a, b) => b.popularity - a.popularity || a.icao.localeCompare(b.icao));
}

/** The type to preselect for an ICAO designator: the most flown variant of it. */
export function aircraftForIcao(
  list: readonly SimbriefAircraft[],
  icao: string | null | undefined
): SimbriefAircraft | undefined {
  const wanted = icao?.trim().toUpperCase();
  if (!wanted) return undefined;
  return list.find((a) => a.id.toUpperCase() === wanted) ?? list.find((a) => a.icao === wanted);
}

/** The types matching what the pilot typed: designator first, then name and engines. */
export function searchSimbriefAircraft(
  list: readonly SimbriefAircraft[],
  query: string,
  limit = 40
): SimbriefAircraft[] {
  const q = query.trim().toUpperCase();
  if (!q) return list.slice(0, limit);
  const rank = (a: SimbriefAircraft) =>
    a.icao === q ? 0 : a.icao.startsWith(q) ? 1 : a.name.toUpperCase().includes(q) ? 2 : 3;
  return list
    .filter(
      (a) =>
        a.icao.includes(q) ||
        a.name.toUpperCase().includes(q) ||
        a.engines.toUpperCase().includes(q)
    )
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, limit);
}

/** The airframes offered for a type: the pilot's own first, then the shared ones. */
export function airframesFor(
  aircraft: SimbriefAircraft | undefined,
  own: readonly SimbriefAirframe[]
): SimbriefAirframe[] {
  if (!aircraft) return [];
  return [
    ...own.filter((a) => a.baseType === aircraft.id || a.baseType === aircraft.icao),
    ...aircraft.airframes,
  ];
}
