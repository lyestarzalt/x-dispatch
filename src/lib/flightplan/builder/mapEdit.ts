/**
 * What a right-click on the map can do to the plan: which route token the point under the
 * cursor would add, which enroute waypoint it would take out, which airport it would set.
 */
import type { MeasureSnap } from '@/lib/measure/measureLabel';
import type { Degrees } from '@/types/units';
import type { LatLon } from './geometry';
import { coordinateToken } from './routeEdit';

/** How far apart two positions may be and still be the same waypoint (about ten metres). */
const SAME_PLACE_DEG: Degrees = 0.0001;

export interface MapPlanEdit {
  /** The route token that adds the point: an ident, or its coordinates. Null when it cannot be added. */
  token: string | null;
  /** The enroute waypoint under the cursor, which can be taken out. */
  removeIndex: number | null;
  /** The airport under the cursor, which can become an end of the plan. */
  airport: { icao: string; name?: string; latitude: number; longitude: number } | null;
}

/**
 * The edits open for a right-clicked point. An airport is only ever an end of the plan; a
 * waypoint the plan already flies can be removed when the route text names it (a procedure's
 * fix cannot); anything else is added by ident, or by coordinates on open map.
 */
export function mapPlanEdit(
  point: LatLon,
  snap: MeasureSnap | null,
  enroute: readonly LatLon[]
): MapPlanEdit {
  if (snap?.kind === 'airport') {
    return {
      token: null,
      removeIndex: null,
      airport: snap.ident ? { icao: snap.ident, name: snap.name, ...point } : null,
    };
  }
  const at = enroute.findIndex(
    (wp) =>
      Math.abs(wp.latitude - point.latitude) < SAME_PLACE_DEG &&
      Math.abs(wp.longitude - point.longitude) < SAME_PLACE_DEG
  );
  if (at >= 0) return { token: null, removeIndex: at, airport: null };
  if (snap?.inPlan) return { token: null, removeIndex: null, airport: null };
  return { token: snap?.ident ?? coordinateToken(point), removeIndex: null, airport: null };
}
