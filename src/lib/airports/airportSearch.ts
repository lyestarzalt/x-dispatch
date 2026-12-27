import type { Airport } from '@/lib/xplaneServices/dataService';

interface AirportSearchEntry {
  airport: Airport;
  icao: string;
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
    name: airport.name.toUpperCase(),
  }));
}

/**
 * Airports whose code or name contains `query`, at most `limit`: the exact
 * code first, then codes that start with it, then codes that contain it, then
 * names. Nothing under `AIRPORT_SEARCH_MIN_LENGTH` characters.
 */
export function searchAirports(index: AirportSearchIndex, query: string, limit: number): Airport[] {
  const needle = query.trim().toUpperCase();
  if (needle.length < AIRPORT_SEARCH_MIN_LENGTH) return [];

  const rank = (entry: AirportSearchEntry): number => {
    if (entry.icao === needle) return 0;
    if (entry.icao.startsWith(needle)) return 1;
    if (entry.icao.includes(needle)) return 2;
    return 3;
  };

  return index
    .filter((entry) => entry.icao.includes(needle) || entry.name.includes(needle))
    .map((entry) => ({ entry, rank: rank(entry) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ entry }) => entry.airport);
}
