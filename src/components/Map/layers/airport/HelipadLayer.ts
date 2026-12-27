import type * as maplibregl from 'maplibre-gl';
import { surfaceColorExpression } from '@/config/mapStyles/surfaceColors';
import { ZOOM_BEHAVIORS } from '@/config/mapStyles/zoomBehaviors';
import { type ParsedAirport, SurfaceType } from '@/types/apt';
import { createHelipadGeoJSON } from '../../utils/geoJsonFactory';
import { BaseLayerRenderer } from './BaseLayerRenderer';
import { surfaceGrainLayer } from './surfaceGrain';

/** The painted circle shows once a pad is more than a few pixels across. */
const MARKING_MIN_ZOOM = 15;

/**
 * Helipads as ground: the pad in its surface colour and grain, with the circle X-Plane paints
 * on it. The H start marker over it belongs to `GateLayer`.
 */
export class HelipadLayer extends BaseLayerRenderer {
  layerId = 'airport-helipads';
  sourceId = 'airport-helipads';
  additionalLayerIds = ['airport-helipads-grain', 'airport-helipad-markings'];

  hasData(airport: ParsedAirport): boolean {
    return airport.helipads.length > 0;
  }

  render(map: maplibregl.Map, airport: ParsedAirport): void {
    if (!this.hasData(airport)) return;
    this.addSource(map, createHelipadGeoJSON(airport.helipads));

    this.addLayer(map, {
      id: this.layerId,
      type: 'fill',
      source: this.sourceId,
      filter: ['==', ['geometry-type'], 'Polygon'],
      minzoom: ZOOM_BEHAVIORS.runways.minZoom,
      paint: { 'fill-color': surfaceColorExpression(), 'fill-opacity': 1 },
    });
    this.addLayer(map, surfaceGrainLayer('airport-helipads-grain', this.sourceId));
    this.addLayer(map, {
      id: 'airport-helipad-markings',
      type: 'line',
      source: this.sourceId,
      // X-Plane paints nothing on a transparent pad: the scenery under it has its own marking.
      filter: [
        'all',
        ['==', ['geometry-type'], 'LineString'],
        ['!=', ['get', 'surface'], SurfaceType.TRANSPARENT],
      ],
      minzoom: MARKING_MIN_ZOOM,
      paint: {
        'line-color': '#FFFFFF',
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 0.75, 18, 2.5, 20, 6],
        'line-opacity': 0.85,
      },
    });
  }
}
