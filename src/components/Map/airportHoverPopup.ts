import { escapeHtml } from '@/lib/utils/escape';
import { calculateBearing, distanceNm } from '@/lib/utils/geomath';
import type { Degrees, NauticalMiles, TrueDegrees } from '@/types/units';

/** A label and its readout under the airport's name in the hover popup. */
export interface AirportHoverLine {
  label: string;
  value: string;
}

/** A position in degrees. */
interface Place {
  latitude: Degrees;
  longitude: Degrees;
}

/** Only codes a METAR can exist for are asked about, so no request leaves for `XLF00AW`. */
export function mayHaveMetar(icao: string): boolean {
  return /^[A-Z]{4}$/.test(icao);
}

/**
 * The course to fly from the aircraft to an airport and how far it is, for a diversion
 * (GitHub #527). Null without an aircraft position.
 */
export function courseFromAircraft(
  aircraft: Place | null,
  airport: Place
): { course: TrueDegrees; distanceNm: NauticalMiles } | null {
  if (!aircraft) return null;
  return {
    course: calculateBearing(
      aircraft.latitude,
      aircraft.longitude,
      airport.latitude,
      airport.longitude
    ),
    distanceNm: distanceNm(
      aircraft.latitude,
      aircraft.longitude,
      airport.latitude,
      airport.longitude
    ),
  };
}

/**
 * The hover popup of an airport on the map: code, name, then the readouts, then whatever
 * block the caller adds (online positions). Every text is escaped; `extraHtml` is trusted.
 */
export function airportHoverHtml(airport: {
  icao: string;
  name: string;
  lines: AirportHoverLine[];
  extraHtml?: string;
}): string {
  const rows = airport.lines
    .map(
      (line) =>
        `<div class="flex justify-between gap-3"><span class="text-muted-foreground">${escapeHtml(line.label)}</span><span class="font-mono tabular-nums">${escapeHtml(line.value)}</span></div>`
    )
    .join('');
  const readouts = rows
    ? `<div class="mt-1.5 border-t border-border/40 pt-1.5 text-xs">${rows}</div>`
    : '';
  return `<div class="bg-card text-foreground px-3 py-2 rounded-lg border border-border"><div class="font-mono font-bold text-info">${escapeHtml(airport.icao)}</div><div class="text-muted-foreground text-sm">${escapeHtml(airport.name)}</div>${readouts}${airport.extraHtml ?? ''}</div>`;
}
