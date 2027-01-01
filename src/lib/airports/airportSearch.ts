import type { Airport } from '@/lib/xplaneServices/dataService';

interface AirportSearchEntry {
  airport: Airport;
  icao: string;
  /** The apt.dat header ID, when the airport is shown under another code. */
  aptId: string;
  iata: string;
  name: string;
}

/** The airport list upper-cased once, so a keystroke compares strings only. */
export type AirportSearchIndex = readonly AirportSearchEntry[];

/** Shortest text that is searched; one letter matches most of the world. */
export const AIRPORT_SEARCH_MIN_LENGTH = 2;

/** Upper-cases once per airport list, not once per airport per keystroke: the list holds tens of thousands. */
export function buildAirportSearchIndex(airports: readonly Airport[]): AirportSearchIndex {
  return airports.map((airport) => ({
    airport,
    icao: airport.icao.toUpperCase(),
    aptId: airport.aptId?.toUpperCase() ?? '',
    iata: airport.iataCode?.toUpperCase() ?? '',
    name: airport.name.toUpperCase(),
  }));
}

/** Larger airports first among equal matches: published procedures, then runways. */
function weight(airport: Airport): number {
  return (airport.hasProcedures ? 100 : 0) + (airport.runwayCount ?? 0);
}

/**
 * Airports whose code or name contains `query`, at most `limit`: the exact
 * code, IATA code or apt.dat header ID first, then codes that start with it, then codes that
 * contain it, then names that start with it, names with a word that starts
 * with it, and names that contain it. Among equal matches the larger airport
 * comes first. Nothing under `AIRPORT_SEARCH_MIN_LENGTH` characters.
 */
export function searchAirports(index: AirportSearchIndex, query: string, limit: number): Airport[] {
  const needle = query.trim().toUpperCase();
  if (needle.length < AIRPORT_SEARCH_MIN_LENGTH) return [];

  const rank = (entry: AirportSearchEntry): number => {
    if (entry.icao === needle || entry.iata === needle || entry.aptId === needle) return 0;
    if (entry.icao.startsWith(needle)) return 1;
    if (entry.icao.includes(needle)) return 2;
    const at = entry.name.indexOf(needle);
    if (at < 0) return -1;
    if (at === 0) return 3;
    return /[A-Z0-9]/.test(entry.name.charAt(at - 1)) ? 5 : 4;
  };

  return index
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank || weight(b.entry.airport) - weight(a.entry.airport))
    .slice(0, limit)
    .map(({ entry }) => entry.airport);
}
