/**
 * Some basemaps draw the world's buildings in 3D from OpenStreetMap. At an airport whose
 * buildings the map draws as X-Plane builds them, the two stand in the same place and through
 * each other, so the basemap's are left out inside the airport. This is the filter that does
 * it, and the airport's area it is given.
 */
import type { FilterSpecification } from 'maplibre-gl';
import type { ParsedAirport } from '@/types/apt';

export type BuildingsArea = GeoJSON.Polygon | GeoJSON.MultiPolygon;

/** The filter as the basemap had it, with `true` where it had none. */
type Kept = FilterSpecification | true;

function outside(area: BuildingsArea): unknown[] {
  return ['>', ['distance', area], 0];
}

/** True for a filter `withoutBuildingsIn` made. */
export function leavesBuildingsOut(filter: unknown): boolean {
  if (!Array.isArray(filter) || filter.length !== 3 || filter[0] !== 'all') return false;
  const last: unknown = filter[2];
  if (!Array.isArray(last) || last[0] !== '>' || last[2] !== 0) return false;
  const measured: unknown = last[1];
  return Array.isArray(measured) && measured[0] === 'distance';
}

/** The filter the basemap gave the layer, whatever has been done to it since; undefined for none. */
export function basemapFilter(filter: unknown): FilterSpecification | undefined {
  const kept = leavesBuildingsOut(filter) ? ((filter as unknown[])[1] as Kept) : (filter as Kept);
  return kept === true || kept === undefined || kept === null ? undefined : kept;
}

const COMPARISONS = new Set(['==', '!=', '>', '>=', '<', '<=']);

/** MapLibre's own test for a filter written as an expression, not in the older syntax. */
function isExpression(filter: unknown): boolean {
  if (typeof filter === 'boolean') return true;
  if (!Array.isArray(filter) || filter.length === 0) return false;
  const [name, first, second] = filter as unknown[];
  if (name === 'has') return filter.length >= 2 && first !== '$id' && first !== '$type';
  if (name === 'in') {
    return filter.length >= 3 && (typeof first !== 'string' || Array.isArray(second));
  }
  if (name === '!in' || name === '!has' || name === 'none') return false;
  if (typeof name === 'string' && COMPARISONS.has(name)) {
    return filter.length !== 3 || Array.isArray(first) || Array.isArray(second);
  }
  if (name === 'any' || name === 'all') return filter.slice(1).every(isExpression);
  return true;
}

/**
 * Whether a layer's filter can be given the airport's area. One in the older syntax cannot:
 * joined to an expression it is read as one too, and then matches nothing.
 */
export function canLeaveBuildingsOut(filter: unknown): boolean {
  return filter === undefined || filter === null || isExpression(filter);
}

/** The layer's filter with every building that touches `area` left out. */
export function withoutBuildingsIn(filter: unknown, area: BuildingsArea): FilterSpecification {
  return ['all', basemapFilter(filter) ?? true, outside(area)] as unknown as FilterSpecification;
}

/**
 * The ground an airport takes up: its boundary where apt.dat gives one, else the box around
 * its runways. Null when it has neither.
 */
export function airportBuildingsArea(airport: ParsedAirport): BuildingsArea | null {
  const rings = airport.boundaries
    .map((boundary) =>
      boundary.paths.map((path) => path.coordinates.map(([lon, lat]) => [lon, lat]))
    )
    .filter((polygon) => (polygon[0]?.length ?? 0) >= 4);
  if (rings.length > 0) return { type: 'MultiPolygon', coordinates: rings };
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const runway of airport.runways) {
    for (const end of runway.ends) {
      west = Math.min(west, end.longitude);
      east = Math.max(east, end.longitude);
      south = Math.min(south, end.latitude);
      north = Math.max(north, end.latitude);
    }
  }
  if (!(west < east) || !(south < north)) return null;
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  };
}
