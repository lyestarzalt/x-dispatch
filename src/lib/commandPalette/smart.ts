import { parseLatLon } from '@/lib/flightplan/builder/routeTokens';
import type { Degrees } from '@/types/units';

/** Two airport codes typed side by side ("EDDM EDDH", "eddm-eddh"): a flight between them. */
export function routeFromText(
  text: string,
  isAirport: (icao: string) => boolean
): { from: string; to: string } | null {
  const codes = text
    .trim()
    .toUpperCase()
    .split(/[\s\->/]+/)
    .filter(Boolean);
  if (codes.length !== 2) return null;
  const [from, to] = codes as [string, string];
  if (from === to || !isAirport(from) || !isAirport(to)) return null;
  return { from, to };
}

/**
 * A position typed as decimal degrees ("48.35 11.78", "48.35, -11.78") or as
 * a flight plan coordinate ("4821N01147E"). Null for anything else, and for
 * two whole numbers, which are more often not a place.
 */
export function positionFromText(text: string): { latitude: Degrees; longitude: Degrees } | null {
  const typed = text.trim().toUpperCase();
  if (!typed) return null;
  const decimal = /^-?\d{1,2}\.\d+[\s,/]+-?\d{1,3}\.\d+$/.test(typed);
  const token = decimal ? typed.replace(/[\s,/]+/, ',') : typed;
  if (!decimal && !/^\d{2,4}[NS]\d{3,5}[EW]$/.test(token)) return null;
  const position = parseLatLon(token);
  if (!position) return null;
  if (Math.abs(position.latitude) > 90 || Math.abs(position.longitude) > 180) return null;
  return position;
}
