import * as maplibregl from 'maplibre-gl';
import {
  surfaceColorExpression,
  surfaceOutlineColorExpression,
} from '@/config/mapStyles/surfaceColors';
import { ZOOM_BEHAVIORS } from '@/config/mapStyles/zoomBehaviors';
import type { ParsedAirport } from '@/types/apt';
import { createPavementGeoJSON } from '../../utils/geoJsonFactory';
import { BaseLayerRenderer } from './BaseLayerRenderer';
import { surfaceGrainLayer } from './surfaceGrain';

/**
 * Every apt.dat taxiway row is a pavement, so this single fill is the
 * taxiway depiction too; drawing the same polygons twice only doubled
 * the fragment cost.
 */
export class PavementLayer extends BaseLayerRenderer {
  layerId = 'airport-pavements';
  sourceId = 'airport-pavements';
  additionalLayerIds = ['airport-pavements-grain'];

  hasData(airport: ParsedAirport): boolean {
    return airport.pavements && airport.pavements.length > 0;
  }

  render(map: maplibregl.Map, airport: ParsedAirport): void {
    if (!this.hasData(airport)) return;

    const geoJSON = createPavementGeoJSON(airport.pavements);
    this.addSource(map, geoJSON);

    // Build color expression for surface types
    const colorExpression = surfaceColorExpression();

    this.addLayer(map, {
      id: this.layerId,
      type: 'fill',
      source: this.sourceId,
      minzoom: ZOOM_BEHAVIORS.pavements.minZoom,
      paint: {
        'fill-color': colorExpression,
        'fill-opacity': 0.99,
        'fill-outline-color': surfaceOutlineColorExpression(),
      },
    });
    this.addLayer(map, surfaceGrainLayer('airport-pavements-grain', this.sourceId));
  }
}
