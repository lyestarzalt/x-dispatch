/**
 * Parser for X-Plane earth_fix.dat file
 * Parses waypoints/fixes with coordinates, region, and area codes
 */
import { z } from 'zod';
import type { Waypoint } from '@/types/navigation';
import { latitude, longitude } from '../schemas';
import { hasMinLength, issueSummary, recordSkip } from '../types';
import type { ParseError, ParseResult } from '../types';

const WaypointLineSchema = z.object({
  latitude,
  longitude,
  id: z.string().min(1),
  region: z.string(),
  areaCode: z.string(),
});

export function parseWaypoints(content: string): ParseResult<Waypoint[]> {
  const startTime = Date.now();
  const lines = content.split('\n');
  const waypoints: Waypoint[] = [];
  const errors: ParseError[] = [];
  let skipped = 0;

  for (let i = 2; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine) continue;
    const line = rawLine.trim();
    if (!line || line === '99') continue;

    const parts = line.split(/\s+/);
    if (!hasMinLength(parts, 5)) {
      skipped++;
      recordSkip(errors, i + 1, 'expected 5 fields');
      continue;
    }

    const result = WaypointLineSchema.safeParse({
      latitude: parseFloat(parts[0]),
      longitude: parseFloat(parts[1]),
      id: parts[2],
      region: parts[3],
      areaCode: parts[4],
    });

    if (!result.success) {
      skipped++;
      recordSkip(errors, i + 1, issueSummary(result.error));
      continue;
    }

    waypoints.push({
      ...result.data,
      description: parts.slice(5).join(' '),
    });
  }

  return {
    data: waypoints,
    errors,
    stats: {
      total: lines.length - 2,
      parsed: waypoints.length,
      skipped,
      timeMs: Date.now() - startTime,
    },
  };
}

/** How a fix is flown, from the first letter of its ARINC 424 waypoint type. */
export type WaypointUsage = 'rnav' | 'conventional' | 'both';

const USAGE_BY_TYPE: Record<string, WaypointUsage> = {
  W: 'rnav', // RNAV waypoint
  R: 'conventional', // named intersection
  C: 'both', // named intersection that is also an RNAV waypoint
};

/**
 * Whether a fix is an RNAV waypoint, a conventional intersection or both. `description`
 * is what follows the region on its earth_fix.dat line ("4464727 HAROB"): the number
 * packs the three ARINC 424 type letters, the first in its lowest byte. Null for any
 * other type (NDB as waypoint, VFR point, unnamed intersection) and for a line without
 * the number (files before XP 11.50).
 */
export function waypointUsage(description: string): WaypointUsage | null {
  const packed = Number(description.trim().split(/\s+/)[0]);
  if (!Number.isInteger(packed) || packed <= 0) return null;
  return USAGE_BY_TYPE[String.fromCharCode(packed & 0xff)] ?? null;
}
