/**
 * The ground an airport's scenery tile paints over the terrain (`lib/airportGround`): aprons
 * and taxiways that are not in apt.dat, grass and soil patches, painted areas and lines. Drawn like the
 * apt.dat pavement, with the same colours and grain, straight above it and under the runways
 * and every line, as X-Plane lays them.
 */
import type * as maplibregl from 'maplibre-gl';
import {
  buildBorderColorExpression,
  buildBorderWidthExpression,
  buildLineColorExpression,
  buildLineWidthExpression,
} from '@/config/mapStyles/lineStyles';
import { surfaceColorExpression } from '@/config/mapStyles/surfaceColors';
import { ZOOM_BEHAVIORS } from '@/config/mapStyles/zoomBehaviors';
import type { GroundPaint } from '@/lib/airportGround/drapedGround';
import { surfaceGrainLayer } from '../airport/surfaceGrain';
import { overlayLayerBeforeId, removeLayersAndSource, safeAddGeoJSONSource } from '../types';

const SOURCE_ID = 'airport-ground-source';
const FILL_ID = 'airport-ground';
const GRAIN_ID = 'airport-ground-grain';
const PAINT_ID = 'airport-ground-paint';
/** The painted signs, drawn by `AirportGroundSignsLayer` and kept in this stack. */
export const AIRPORT_GROUND_SIGNS_LAYER_ID = 'airport-ground-signs';
const LINES_SOURCE_ID = 'airport-ground-lines-source';
const LINE_BORDER_ID = 'airport-ground-lines-border';
const LINE_ID = 'airport-ground-lines';
const TERRAIN_ID = 'airport-ground-terrain';
const TERRAIN_GRAIN_ID = 'airport-ground-terrain-grain';
/** Grass, soil, gravel and water go under the apt.dat pavement, as X-Plane lays them. */
const UNDER_PAVEMENT = [TERRAIN_ID, TERRAIN_GRAIN_ID];
/** Bottom to top: the pavement, the signs painted on it, then the painted lines. */
const STACK = [FILL_ID, GRAIN_ID, PAINT_ID, AIRPORT_GROUND_SIGNS_LAYER_ID, LINE_BORDER_ID, LINE_ID];
export const AIRPORT_GROUND_LAYER_IDS = [
  ...UNDER_PAVEMENT,
  FILL_ID,
  GRAIN_ID,
  PAINT_ID,
  LINE_BORDER_ID,
  LINE_ID,
];

/**
 * X-Plane draws in groups: terrain, then taxiways, runways and markings. A scenery's grass and
 * soil are terrain, under the apt.dat pavement; its own pavement and paint lie over that.
 * These are the apt.dat surface codes that are terrain.
 */
const TERRAIN_SURFACES = [3, 4, 5, 12, 13, 14];
const isTerrain: maplibregl.ExpressionSpecification = [
  'in',
  ['get', 'surface'],
  ['literal', TERRAIN_SURFACES],
];
/** The apt.dat pavement, and the airport layers that lie on it and on this ground. */
const PAVEMENT = 'airport-pavements';
const DRAWN_BELOW = 'airport-pavements-grain';
const DRAWN_ABOVE = [
  'airport-runways',
  'airport-helipads',
  'airport-linear-features',
  'airport-runway-markings',
];

/** Paint as it weathers on an apron: none of them pure. */
const PAINT_COLORS: Readonly<Record<GroundPaint, string>> = {
  white: '#E6E6E1',
  yellow: '#E2B93B',
  red: '#B5483C',
  green: '#4E8A5A',
  blue: '#3F6FA8',
  black: '#26282B',
};
/** A safety area is stripes with the apron showing between them, so it is drawn half through. */
const HATCHED_OPACITY = 0.45;

function paintColor(): maplibregl.ExpressionSpecification {
  const expression: unknown[] = ['match', ['get', 'paint']];
  for (const [name, color] of Object.entries(PAINT_COLORS)) expression.push(name, color);
  expression.push(['coalesce', ['get', 'color'], 'transparent']);
  return expression as maplibregl.ExpressionSpecification;
}

/** The layer this ground goes under: whatever follows the apt.dat pavement on the map. */
function beforeId(map: maplibregl.Map): string | undefined {
  // `getLayersOrder`, never `getStyle().layers`: that list leaves out custom layers, and the
  // painted signs are one.
  const ids = map.getLayersOrder();
  const pavement = ids.indexOf(DRAWN_BELOW);
  if (pavement >= 0) {
    const next = ids.slice(pavement + 1).find((id) => !STACK.includes(id));
    if (next) return next;
  }
  return DRAWN_ABOVE.find((id) => map.getLayer(id)) ?? overlayLayerBeforeId(map);
}

/** Where the painted signs go on the map: over this ground, under its lines. */
export function airportGroundSignsBeforeId(map: maplibregl.Map): string | undefined {
  return map.getLayer(LINE_BORDER_ID) ? LINE_BORDER_ID : beforeId(map);
}

/** The layer the scenery's grass and soil go under: the apt.dat pavement. */
function terrainBeforeId(map: maplibregl.Map): string | undefined {
  if (map.getLayer(PAVEMENT)) return PAVEMENT;
  const first = STACK.find((id) => map.getLayer(id));
  return first ?? beforeId(map);
}

/**
 * Moves a run of layers under `before` unless they are there already, in order. It runs on
 * every style change and a move is one, so it must find the run in place once it is: read
 * from a list without the signs' custom layer it never did, and the map drew without end.
 */
function keepStack(map: maplibregl.Map, stack: readonly string[], before: string | undefined) {
  const mine = stack.filter((id) => map.getLayer(id));
  if (mine.length === 0) return;
  const ids = map.getLayersOrder();
  const start = ids.indexOf(mine[0] ?? '');
  const inPlace =
    mine.every((id, i) => ids[start + i] === id) && ids[start + mine.length] === before;
  if (inPlace) return;
  for (const id of mine) map.moveLayer(id, before);
}

/**
 * Puts the ground back in its place when it is not there: the airport's own layers are drawn
 * after it when the ground was already known, and would otherwise end up under it.
 */
export function keepAirportGroundInPlace(map: maplibregl.Map): void {
  if (!map.getStyle()) return;
  keepStack(map, STACK, beforeId(map));
  keepStack(map, UNDER_PAVEMENT, terrainBeforeId(map));
}

/** Whether the ground is on the map now: a basemap change can take it off. */
export function airportGroundShown(map: maplibregl.Map): boolean {
  return Boolean(map.getStyle() && map.getLayer(FILL_ID) && map.getLayer(LINE_ID));
}

/**
 * Draws the ground and its painted lines, or replaces them in place when the layers are
 * already there. `lines` carry the apt.dat line code as `lineType`, as apt.dat lines do.
 */
export function addAirportGroundLayer(
  map: maplibregl.Map,
  data: GeoJSON.FeatureCollection,
  lines: GeoJSON.FeatureCollection
): void {
  safeAddGeoJSONSource(map, SOURCE_ID, data);
  safeAddGeoJSONSource(map, LINES_SOURCE_ID, lines);
  if (map.getLayer(FILL_ID)) return;
  const before = beforeId(map);
  const minzoom = ZOOM_BEHAVIORS.pavements.minZoom;
  const isPavement: maplibregl.FilterSpecification = ['all', ['has', 'surface'], ['!', isTerrain]];
  const grain = surfaceGrainLayer(GRAIN_ID, SOURCE_ID);
  const terrainGrain = surfaceGrainLayer(TERRAIN_GRAIN_ID, SOURCE_ID);
  map.addLayer(
    {
      id: FILL_ID,
      type: 'fill',
      source: SOURCE_ID,
      minzoom,
      filter: isPavement,
      paint: { 'fill-color': surfaceColorExpression(), 'fill-opacity': 0.99 },
    },
    before
  );
  map.addLayer({ ...grain, filter: isPavement }, before);
  const underPavement = terrainBeforeId(map);
  map.addLayer(
    {
      id: TERRAIN_ID,
      type: 'fill',
      source: SOURCE_ID,
      minzoom,
      filter: isTerrain,
      paint: { 'fill-color': surfaceColorExpression(), 'fill-opacity': 0.99 },
    },
    underPavement
  );
  map.addLayer({ ...terrainGrain, filter: isTerrain }, underPavement);
  map.addLayer(
    {
      id: PAINT_ID,
      type: 'fill',
      source: SOURCE_ID,
      minzoom,
      filter: ['!', ['has', 'surface']],
      paint: {
        'fill-color': paintColor(),
        'fill-opacity': ['case', ['get', 'hatched'], HATCHED_OPACITY, 0.95],
      },
    },
    before
  );
  // The same paint as the apt.dat lines (`LinearFeatureLayer`), which lie over these.
  map.addLayer(
    {
      id: LINE_BORDER_ID,
      type: 'line',
      source: LINES_SOURCE_ID,
      minzoom: ZOOM_BEHAVIORS.linearFeatures.minZoom,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': buildBorderColorExpression(),
        'line-width': buildBorderWidthExpression(),
        'line-opacity': 0.9,
      },
    },
    before
  );
  map.addLayer(
    {
      id: LINE_ID,
      type: 'line',
      source: LINES_SOURCE_ID,
      minzoom: ZOOM_BEHAVIORS.linearFeatures.minZoom,
      paint: {
        'line-color': buildLineColorExpression(),
        'line-width': buildLineWidthExpression(),
        'line-opacity': 1,
      },
    },
    before
  );
}

export function removeAirportGroundLayer(map: maplibregl.Map): void {
  removeLayersAndSource(map, FILL_ID, SOURCE_ID, [GRAIN_ID, PAINT_ID, ...UNDER_PAVEMENT]);
  removeLayersAndSource(map, LINE_ID, LINES_SOURCE_ID, [LINE_BORDER_ID]);
}
