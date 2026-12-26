/**
 * The logbook's own map: every recorded flight as a thin line, the selected one on top,
 * and a dot with its code at each airport flown to or from.
 */
import type * as maplibregl from 'maplibre-gl';
import type { LogbookMapData } from '@/lib/flightRecorder/logbookGeo';
import { AIRPORT_DOT_FILL, AIRPORT_DOT_STROKE, type BasemapTheme } from '@/lib/map/basemapTheme';
import { labelFont } from '@/lib/map/labelFonts';
import { safeAddGeoJSONSource } from '../types';

const TRACKS_SOURCE_ID = 'logbook-tracks-source';
const PLACES_SOURCE_ID = 'logbook-places-source';

const TRACKS_LAYER_ID = 'logbook-tracks';
const SELECTED_CASING_LAYER_ID = 'logbook-track-selected-casing';
const SELECTED_LAYER_ID = 'logbook-track-selected';
const PLACE_LABELS_LAYER_ID = 'logbook-place-labels';
/** Wide and invisible, so a thin line is easy to click. */
export const LOGBOOK_TRACK_HIT_LAYER_ID = 'logbook-tracks-hit';
export const LOGBOOK_PLACES_LAYER_ID = 'logbook-places';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const LIGHT = '#ffffff';

const TRACK_OPACITY = 0.6;
/** The other flights step back while one is selected. */
const TRACK_OPACITY_DIMMED = 0.18;

export function addLogbookLayers(map: maplibregl.Map, theme: BasemapTheme): void {
  const onLight = theme === 'light';
  const ink = onLight ? AIRPORT_DOT_STROKE : LIGHT;
  const halo = onLight ? LIGHT : AIRPORT_DOT_STROKE;

  safeAddGeoJSONSource(map, TRACKS_SOURCE_ID, EMPTY);
  safeAddGeoJSONSource(map, PLACES_SOURCE_ID, EMPTY);
  if (map.getLayer(TRACKS_LAYER_ID)) return;

  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  map.addLayer({
    id: TRACKS_LAYER_ID,
    type: 'line',
    source: TRACKS_SOURCE_ID,
    filter: ['!', ['get', 'selected']],
    layout: round,
    paint: { 'line-color': AIRPORT_DOT_FILL, 'line-width': 1.3, 'line-opacity': TRACK_OPACITY },
  });
  map.addLayer({
    id: LOGBOOK_TRACK_HIT_LAYER_ID,
    type: 'line',
    source: TRACKS_SOURCE_ID,
    layout: round,
    paint: { 'line-color': AIRPORT_DOT_FILL, 'line-width': 12, 'line-opacity': 0 },
  });
  map.addLayer({
    id: SELECTED_CASING_LAYER_ID,
    type: 'line',
    source: TRACKS_SOURCE_ID,
    filter: ['get', 'selected'],
    layout: round,
    paint: { 'line-color': halo, 'line-width': 5 },
  });
  map.addLayer({
    id: SELECTED_LAYER_ID,
    type: 'line',
    source: TRACKS_SOURCE_ID,
    filter: ['get', 'selected'],
    layout: round,
    paint: { 'line-color': ink, 'line-width': 2.6 },
  });
  map.addLayer({
    id: LOGBOOK_PLACES_LAYER_ID,
    type: 'circle',
    source: PLACES_SOURCE_ID,
    paint: {
      'circle-radius': 3.2,
      'circle-color': AIRPORT_DOT_STROKE,
      'circle-stroke-color': AIRPORT_DOT_FILL,
      'circle-stroke-width': 1.6,
    },
  });
  map.addLayer({
    id: PLACE_LABELS_LAYER_ID,
    type: 'symbol',
    source: PLACES_SOURCE_ID,
    layout: {
      'text-field': ['get', 'icao'],
      'text-font': labelFont(map, 'semibold'),
      'text-size': 11,
      'text-offset': [0, 0.9],
      'text-anchor': 'top',
    },
    paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.4 },
  });
}

export function setLogbookData(map: maplibregl.Map, data: LogbookMapData): void {
  if (!map.getLayer(TRACKS_LAYER_ID)) return;
  safeAddGeoJSONSource(map, TRACKS_SOURCE_ID, data.tracks);
  safeAddGeoJSONSource(map, PLACES_SOURCE_ID, data.places);
  const anySelected = data.tracks.features.some((f) => f.properties.selected);
  map.setPaintProperty(
    TRACKS_LAYER_ID,
    'line-opacity',
    anySelected ? TRACK_OPACITY_DIMMED : TRACK_OPACITY
  );
}
