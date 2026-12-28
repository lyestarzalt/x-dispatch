/**
 * The runway lines of an airport's CIFP file:
 *
 *   RWY:RW08 ,-0198,      ,01907, ,OEJ ,0,   ;N47153197,E011195411,0197;
 *
 * Runway, published gradient in thousandths of a percent (often blank), ellipsoid height,
 * landing threshold elevation in feet; then the threshold's position and displacement.
 */
import { normalizeRunwayName } from '@/lib/flightplan/builder/runways';
import type { CifpRunwayEnd } from '@/types/navigation';

/** `N47153197` or `E011195411`: degrees, minutes and hundredths of a second. */
function parseDms(text: string): number | null {
  const match = /^([NSEW])(\d{2,3})(\d{2})(\d{4})$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[2]) + Number(match[3]) / 60 + Number(match[4]) / 100 / 3600;
  return match[1] === 'S' || match[1] === 'W' ? -value : value;
}

/** A whole number field; null when blank or not a number. */
function parseWhole(text: string | undefined): number | null {
  const trimmed = text?.trim() ?? '';
  return /^[+-]?\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/** Every runway end a CIFP file lists with a threshold elevation and a position. */
export function parseCifpRunways(content: string): CifpRunwayEnd[] {
  const ends: CifpRunwayEnd[] = [];
  for (const line of content.split('\n')) {
    if (!line.startsWith('RWY:')) continue;
    const [head, tail] = line.slice(4).split(';');
    const fields = head?.split(',') ?? [];
    const position = tail?.split(',') ?? [];
    const name = normalizeRunwayName(fields[0]);
    const thresholdElevationFt = parseWhole(fields[3]);
    const latitude = parseDms(position[0] ?? '');
    const longitude = parseDms(position[1] ?? '');
    if (!name || thresholdElevationFt === null || latitude === null || longitude === null) continue;
    const gradient = parseWhole(fields[1]);
    ends.push({
      name,
      latitude,
      longitude,
      thresholdElevationFt,
      gradientPercent: gradient === null ? null : gradient / 1000,
    });
  }
  return ends;
}
