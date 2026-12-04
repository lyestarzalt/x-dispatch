import type * as maplibregl from 'maplibre-gl';
import { bringNetworkAtcLayersToTop } from './NetworkAtcLayer';
import { bringNetworkRouteLayersToTop } from './NetworkRouteLayer';
import { bringNetworkTrafficLayersToTop } from './NetworkTrafficLayer';
import { bringVatsimSectorLayersToTop } from './VatsimSectorLayer';

/** Network overlays sit above airport geometry: sectors, then ATC badges, the selected route, the pilots. */
export function bringNetworkOverlaysToTop(map: maplibregl.Map): void {
  bringVatsimSectorLayersToTop(map);
  bringNetworkAtcLayersToTop(map);
  bringNetworkRouteLayersToTop(map);
  bringNetworkTrafficLayersToTop(map, 'vatsim');
  bringNetworkTrafficLayersToTop(map, 'ivao');
}
