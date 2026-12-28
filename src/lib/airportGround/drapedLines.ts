/**
 * The lines an airport's scenery tile paints (`.lin`), which apt.dat does not list: taxi
 * lines, apron and road markings. X-Plane's library names each painted line by its apt.dat
 * line code (`lib/airport/lines/1_single_taxi.lin`, `22_road_edge_dash.lin`), so they are
 * drawn exactly as the apt.dat lines are. Left out: every other line, which is wear, seams,
 * drains and paths, not paint.
 */
import { PathParser } from '@/lib/parsers/apt/pathParser';
import type { DsfPlacements, DsfPolygonPlacement } from '@/lib/parsers/dsf/placements';
import type { LinearFeature } from '@/types/apt';
import type { LonLatPath } from '@/types/geo';
import type { Degrees } from '@/types/units';

/** The apt.dat line code of one of X-Plane's painted lines, by its name; null for any other. */
export function paintedLineCode(name: string): number | null {
  const match = /^lib\/airport\/lines\/(\d+)_[^/]*\.lin$/.exec(name.replace(/\\/g, '/'));
  return match ? Number(match[1]) : null;
}

/**
 * A draped line's path. Its corners are straight or curved as an apt.dat line's are, so they
 * are read by the same code; `param` 1 closes it into a ring. Null under two corners.
 */
export function drapedPath(
  polygon: Pick<DsfPolygonPlacement, 'param' | 'windings'>
): LonLatPath | null {
  const winding = polygon.windings[0] ?? [];
  if (winding.length < 2) return null;
  const closed = polygon.param === 1;
  const rows = winding.map((corner, i) => {
    const last = i === winding.length - 1;
    const [longitude = 0, latitude = 0, controlLongitude, controlLatitude] = corner;
    const curved =
      controlLongitude !== undefined &&
      controlLatitude !== undefined &&
      (controlLongitude !== longitude || controlLatitude !== latitude);
    if (curved) {
      const row = last ? (closed ? 114 : 116) : 112;
      return `${row} ${latitude} ${longitude} ${controlLatitude} ${controlLongitude}`;
    }
    return `${last ? (closed ? 113 : 115) : 111} ${latitude} ${longitude}`;
  });
  const [path] = new PathParser(rows).getPaths('line');
  return path && path.coordinates.length >= 2 ? path.coordinates : null;
}

/** The painted lines one tile lays for an airport (`ofAirport` as in `groundFromPlacements`). */
export function linesFromPlacements(
  placements: DsfPlacements,
  ofAirport: (tagged: string | null, longitude: Degrees, latitude: Degrees) => boolean
): LinearFeature[] {
  const codes = placements.polygonNames.map(paintedLineCode);
  const lines: LinearFeature[] = [];
  for (const polygon of placements.polygons) {
    const code = codes[polygon.definition];
    if (code === null || code === undefined || code < 1) continue;
    const first = polygon.windings[0]?.[0];
    if (!first || !ofAirport(polygon.airport, first[0] ?? 0, first[1] ?? 0)) continue;
    const coordinates = drapedPath(polygon);
    if (!coordinates) continue;
    lines.push({
      name: placements.polygonNames[polygon.definition] ?? '',
      painted_line_type: code,
      lighting_line_type: 0,
      coordinates,
    });
  }
  return lines;
}
