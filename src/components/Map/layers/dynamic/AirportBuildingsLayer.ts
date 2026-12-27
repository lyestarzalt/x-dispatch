/**
 * The buildings of the open airport (terminals, hangars, towers) as plain blocks, each as
 * tall as X-Plane builds it. They stand on the apron drawn from apt.dat and under every
 * label, traffic symbol and route, so nothing a pilot reads is hidden behind one.
 */
import type * as maplibregl from 'maplibre-gl';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import { overlayLayerBeforeId, removeLayersAndSource, safeAddGeoJSONSource } from '../types';

const SOURCE_ID = 'airport-buildings-source';
const LAYER_ID = 'airport-buildings';
export const AIRPORT_BUILDINGS_LAYER_IDS = [LAYER_ID];

/** Below this the airport is a dot and its buildings a smudge. */
const MIN_ZOOM = 12;

/** The first airport layer that must stay readable above a building, when it is on the map. */
const DRAWN_ABOVE = ['airport-gates', 'airport-gate-labels', 'airport-windsocks'];

/**
 * A neutral block for each basemap: lighter than a dark map's apron, darker than a light
 * map's, so it reads as a volume without a colour of its own.
 */
const BLOCK_COLOR: Record<BasemapTheme, string> = {
  dark: '#59616D',
  light: '#AEB5BF',
  satellite: '#8B929C',
  custom: '#8A929D',
};

function beforeId(map: maplibregl.Map): string | undefined {
  return DRAWN_ABOVE.find((id) => map.getLayer(id)) ?? overlayLayerBeforeId(map);
}

/** Draws the buildings, or replaces them in place when the layer is already there. */
export function addAirportBuildingsLayer(
  map: maplibregl.Map,
  data: GeoJSON.FeatureCollection,
  theme: BasemapTheme
): void {
  safeAddGeoJSONSource(map, SOURCE_ID, data);
  if (map.getLayer(LAYER_ID)) {
    map.setPaintProperty(LAYER_ID, 'fill-extrusion-color', BLOCK_COLOR[theme]);
    map.setPaintProperty(LAYER_ID, 'fill-extrusion-opacity', 1);
    return;
  }
  map.addLayer(
    {
      id: LAYER_ID,
      type: 'fill-extrusion',
      source: SOURCE_ID,
      minzoom: MIN_ZOOM,
      paint: {
        'fill-extrusion-color': BLOCK_COLOR[theme],
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': 0,
        // Solid: a see-through block shows the ground and the blocks behind it through its
        // walls, and a terminal built of twenty pieces turns into stacked panes of glass.
        'fill-extrusion-opacity': 1,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    beforeId(map)
  );
}

export function removeAirportBuildingsLayer(map: maplibregl.Map): void {
  removeLayersAndSource(map, LAYER_ID, SOURCE_ID);
}
