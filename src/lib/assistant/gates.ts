/**
 * The gate list an assistant sees: filtered and short, so a 300-gate airport
 * does not flood it, with a number per gate because names repeat.
 */
import {
  STAND_CODES,
  type StandCode,
  normalizeOperation,
  normalizeWidthCode,
} from '@/lib/airports/standIdentity';
import type { StartupLocation } from '@/types/apt';

/** Gates returned when the assistant gives no limit. */
export const GATE_LIST_DEFAULT = 25;
export const GATE_LIST_MAX = 100;

export interface GateFilter {
  /** Text the gate name contains. */
  search?: string;
  /** The aircraft's size letter: gates of that size or larger match. */
  fits_size?: StandCode;
  use?: 'airline' | 'cargo' | 'general_aviation' | 'military';
  /** ICAO airline code; gates open to every airline do not match. */
  airline?: string;
  limit?: number;
}

export interface GateEntry {
  /** 1-based position in the airport's gate list, for choose_start_position. */
  gate: number;
  name: string;
  size: string | null;
  use: string;
  airlines?: string[];
}

export interface GateList {
  gates: GateEntry[];
  gates_matching: number;
  gates_total: number;
  /** Counts over the matching gates, given when the list was cut short. */
  summary?: { by_size: Record<string, number>; by_use: Record<string, number>; hint: string };
}

function count(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

export function listGates(locations: readonly StartupLocation[], filter: GateFilter): GateList {
  const search = filter.search?.trim().toUpperCase();
  const airline = filter.airline?.trim().toLowerCase();
  const minSize = filter.fits_size ? STAND_CODES.indexOf(filter.fits_size) : -1;

  const all = locations.map((g, i) => ({
    gate: i + 1,
    name: g.name.trim(),
    size: normalizeWidthCode(g.icaoWidthCode) ?? null,
    use: normalizeOperation(g.operationType),
    airlines: (g.airlines ?? []).map((a) => a.toLowerCase()),
  }));
  const matching = all.filter((g) => {
    if (search && !g.name.toUpperCase().includes(search)) return false;
    if (minSize >= 0 && (g.size === null || STAND_CODES.indexOf(g.size as StandCode) < minSize)) {
      return false;
    }
    if (filter.use && g.use !== filter.use) return false;
    if (airline && !g.airlines.includes(airline)) return false;
    return true;
  });
  // The smallest gate that fits comes first: that is the one a pilot would take.
  if (minSize >= 0) matching.sort((a, b) => (a.size ?? '').localeCompare(b.size ?? ''));

  const limit = Math.min(Math.max(filter.limit ?? GATE_LIST_DEFAULT, 1), GATE_LIST_MAX);
  const shown = matching.slice(0, limit);
  const list: GateList = {
    gates: shown.map(({ airlines, ...g }) => (airlines.length > 0 ? { ...g, airlines } : g)),
    gates_matching: matching.length,
    gates_total: all.length,
  };
  if (matching.length > shown.length) {
    list.summary = {
      by_size: count(matching.map((g) => g.size ?? 'unknown')),
      by_use: count(matching.map((g) => g.use)),
      hint: 'Narrow the list with search, fits_size, use or airline.',
    };
  }
  return list;
}

/** Gates with this name, as 0-based positions in the airport's list. */
export function gatesNamed(locations: readonly StartupLocation[], name: string): number[] {
  const wanted = name.trim().toUpperCase();
  return locations.flatMap((g, i) => (g.name.trim().toUpperCase() === wanted ? [i] : []));
}
