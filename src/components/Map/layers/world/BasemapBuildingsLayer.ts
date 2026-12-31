/**
 * The 3D buildings a basemap draws by itself ("Light + 3D"), kept out of an airport whose
 * buildings the map draws as X-Plane builds them: two terminals in one place stand through
 * each other.
 */
import type * as maplibregl from 'maplibre-gl';
import {
  type BuildingsArea,
  basemapFilter,
  canLeaveBuildingsOut,
  leavesBuildingsOut,
  withoutBuildingsIn,
} from '@/lib/map/basemapBuildings';

/** The area each map's basemap buildings are left out of now. */
const leftOut = new WeakMap<maplibregl.Map, BuildingsArea>();

/**
 * Leaves the basemap's 3D buildings out of `area`, or brings them all back for null. Safe to
 * call on every style change: a layer already set for this area is not touched, and a new
 * basemap's layers, which come with their own filter, are set again.
 */
export function setBasemapBuildingsLeftOut(map: maplibregl.Map, area: BuildingsArea | null): void {
  const same = area !== null && leftOut.get(map) === area;
  // The order alone is read, never the whole style: this runs on every style change.
  for (const id of map.getLayersOrder()) {
    // The app adds no extruded layer of its own: every one is the basemap's.
    if (map.getLayer(id)?.type !== 'fill-extrusion') continue;
    const current: unknown = map.getFilter(id);
    const set = leavesBuildingsOut(current);
    if (area === null) {
      if (set) map.setFilter(id, basemapFilter(current) ?? null);
    } else if ((!set || !same) && canLeaveBuildingsOut(current)) {
      map.setFilter(id, withoutBuildingsIn(current, area));
    }
  }
  if (area) leftOut.set(map, area);
  else leftOut.delete(map);
}
