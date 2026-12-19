import { isRecord } from '@/lib/utils/typeGuards';
import type { Milliseconds } from '@/types/units';
import { parseTimestamp, text } from './ofp';

/**
 * The signed-in pilot's recent flight plans (`GET /v2/flightplans`) and SimBrief's OFP layouts
 * (`GET /v2/plan/inputs`). The flight list is a plain array of flat records (`request_id`,
 * `origin_icao`, `destination_icao`, `aircraft_icao`, `generated_time`, seen 2026-12-19); the
 * names an OFP uses for the same facts are still read, in case the answer changes.
 */
export const SIMBRIEF_FLIGHTPLANS_URL = 'https://api.simbrief.com/v2/flightplans';
export const SIMBRIEF_INPUTS_URL = 'https://api.simbrief.com/v2/plan/inputs';

/** What a flight plan is asked for by: a request, static or sequence ID. */
export const FLIGHT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface SimbriefFlightSummary {
  /** What the full OFP is fetched with. */
  id: string;
  origin: string;
  destination: string;
  /** ICAO type, when the list gives it. */
  aircraft: string;
  /** Airline and flight number or the callsign, when the list gives one. */
  flight: string;
  generatedMs: Milliseconds | null;
  /** The SimBrief Pilot ID the plan belongs to, when the list gives it. */
  pilotId: string;
}

const first = (...values: unknown[]): string => {
  for (const value of values) {
    const found = text(value);
    if (found) return found;
  }
  return '';
};
const part = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

function parseFlight(item: unknown): SimbriefFlightSummary | null {
  if (!isRecord(item)) return null;
  const id = first(item.request_id, part(item.params, 'request_id'), item.id, item.static_id);
  const origin = first(
    item.origin_icao,
    part(item.origin, 'icao_code'),
    item.origin,
    item.orig,
    item.departure
  );
  const destination = first(
    item.destination_icao,
    part(item.destination, 'icao_code'),
    item.destination,
    item.dest,
    item.arrival
  );
  if (!FLIGHT_ID_RE.test(id) || !origin || !destination) return null;
  const general = item.general;
  const number = first(part(general, 'flight_number'), item.flight_number, item.fltnum);
  const airline = first(part(general, 'icao_airline'), item.icao_airline, item.airline);
  const generated = parseTimestamp(
    first(
      item.generated_time,
      part(item.params, 'time_generated'),
      item.time_generated,
      item.created,
      item.date
    )
  );
  return {
    id,
    origin: origin.toUpperCase().slice(0, 4),
    destination: destination.toUpperCase().slice(0, 4),
    aircraft: first(
      item.aircraft_icao,
      part(item.aircraft, 'icao_code'),
      part(item.aircraft, 'icaocode'),
      item.aircraft,
      item.type
    )
      .toUpperCase()
      .slice(0, 8),
    flight: first(part(item.atc, 'callsign'), item.callsign) || `${airline}${number}`,
    generatedMs: generated ? generated.getTime() : null,
    pilotId: /^\d{1,12}$/.test(first(item.pilot_id)) ? first(item.pilot_id) : '',
  };
}

/** The flights in the answer, newest first; empty when it holds none. */
export function parseFlightList(body: string | null): SimbriefFlightSummary[] {
  let raw: unknown;
  try {
    raw = JSON.parse(body ?? '');
  } catch {
    return [];
  }
  const lists = Array.isArray(raw)
    ? [raw]
    : isRecord(raw)
      ? Object.values(raw).filter(Array.isArray)
      : [];
  const seen = new Set<string>();
  return lists
    .flatMap((list) => (list as unknown[]).map(parseFlight))
    .filter((f): f is SimbriefFlightSummary => f !== null && !seen.has(f.id) && !!seen.add(f.id))
    .sort((a, b) => (b.generatedMs ?? 0) - (a.generatedMs ?? 0));
}

export interface SimbriefLayout {
  /** What `planformat` is sent as. */
  id: string;
  name: string;
}

/** The OFP layouts, most used first; empty when the answer is not that list. */
export function parseLayouts(body: string | null): SimbriefLayout[] {
  let raw: unknown;
  try {
    raw = JSON.parse(body ?? '');
  } catch {
    return [];
  }
  const list = isRecord(raw) && Array.isArray(raw.layouts) ? raw.layouts : [];
  return list
    .filter(isRecord)
    .map((item) => ({
      id: text(item.id),
      name: text(item.name) || text(item.name_short) || text(item.id),
      popularity: typeof item.popularity === 'number' ? item.popularity : 0,
    }))
    .filter((layout) => /^[a-z0-9_-]{2,16}$/.test(layout.id))
    .sort((a, b) => b.popularity - a.popularity)
    .map(({ id, name }) => ({ id, name }));
}

/**
 * The shape of a JSON answer without any of its values: key names, list lengths and the keys
 * of a list's first item. Logged when an answer could not be read, so the parser can be fixed
 * without the pilot's data ever reaching a log.
 */
export function answerShape(body: string | null): string {
  let raw: unknown;
  try {
    raw = JSON.parse(body ?? '');
  } catch {
    return body ? 'not JSON' : 'empty';
  }
  const describe = (value: unknown, depth: number): string => {
    if (Array.isArray(value)) {
      return `[${value.length}${value.length > 0 && depth > 0 ? ` of ${describe(value[0], depth - 1)}` : ''}]`;
    }
    if (isRecord(value)) {
      const keys = Object.keys(value).slice(0, 40);
      return depth > 0
        ? `{${keys.map((k) => `${k}: ${describe(value[k], depth - 1)}`).join(', ')}}`
        : `{${keys.join(', ')}}`;
    }
    return value === null ? 'null' : typeof value;
  };
  return describe(raw, 2).slice(0, 1500);
}
