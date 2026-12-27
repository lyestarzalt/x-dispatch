/**
 * Installed scenery on the map: one square per one-degree tile, coloured by the heaviest
 * kind of pack that ships it (terrain, overlay, airport). A tile two enabled terrain packs
 * ship is hatched in red, since X-Plane draws only the first. Squares whose packs are all
 * switched off are faint. The hover popup is built from the feature's properties.
 */
import i18n from 'i18next';
import type * as maplibregl from 'maplibre-gl';
import {
  type CoverageTile,
  coverageGeoJSON,
  tilesGeoJSON,
} from '@/lib/addonManager/scenery/coverage';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import { labelFont } from '@/lib/map/labelFonts';
import { escapeHtml } from '@/lib/utils/escape';
import { removeLayersAndSource, safeAddGeoJSONSource } from '../types';

const SOURCE_ID = 'scenery-coverage-source';
const FILL_ID = 'scenery-coverage-fill';
const OUTLINE_ID = 'scenery-coverage-outline';
const OVERLAP_ID = 'scenery-coverage-overlap';

const PICKED_SOURCE_ID = 'scenery-coverage-picked-source';
const PICKED_FILL_ID = 'scenery-coverage-picked-fill';
const PICKED_OUTLINE_ID = 'scenery-coverage-picked-outline';
const AIRPORTS_SOURCE_ID = 'scenery-coverage-airports-source';
const AIRPORTS_DOT_ID = 'scenery-coverage-airports';
const AIRPORTS_LABEL_ID = 'scenery-coverage-airports-labels';

/** The brand colour (`--primary`), as the measure tool draws with. */
const PICKED_COLOR = '#0FB5E8';

/** The layer that receives hover. */
export const SCENERY_COVERAGE_HIT_LAYER_ID = FILL_ID;
export const SCENERY_COVERAGE_LAYER_IDS = [FILL_ID, OUTLINE_ID, OVERLAP_ID];

/** The panel's category hues (`--cat-amber`, `--cat-sky`, `--cat-emerald`, `--cat-red`) as hex. */
export const SCENERY_COVERAGE_COLORS = {
  mesh: '#D9A441',
  overlay: '#4FB8E8',
  airport: '#5FC98B',
  overlap: '#F08A7E',
};

const KIND_COLOR: maplibregl.ExpressionSpecification = [
  'match',
  ['get', 'kind'],
  'mesh',
  SCENERY_COVERAGE_COLORS.mesh,
  'overlay',
  SCENERY_COVERAGE_COLORS.overlay,
  SCENERY_COVERAGE_COLORS.airport,
];

/** Draws the tiles, or updates them in place when the layers are already there. */
export function addSceneryCoverageLayer(
  map: maplibregl.Map,
  tiles: CoverageTile[],
  theme: BasemapTheme
): void {
  if (!map.getStyle()) return;
  safeAddGeoJSONSource(map, SOURCE_ID, coverageGeoJSON(tiles));
  // A light basemap needs a heavier tint for the same contrast.
  const strong = theme === 'light' ? 0.42 : 0.3;
  const fillOpacity: maplibregl.ExpressionSpecification = [
    'case',
    ['==', ['get', 'allOff'], true],
    0.08,
    strong,
  ];
  if (map.getLayer(FILL_ID)) {
    map.setPaintProperty(FILL_ID, 'fill-opacity', fillOpacity);
    return;
  }
  map.addLayer({
    id: FILL_ID,
    type: 'fill',
    source: SOURCE_ID,
    paint: { 'fill-color': KIND_COLOR, 'fill-opacity': fillOpacity },
  });
  map.addLayer({
    id: OUTLINE_ID,
    type: 'line',
    source: SOURCE_ID,
    paint: {
      'line-color': KIND_COLOR,
      'line-width': 1,
      'line-opacity': ['case', ['==', ['get', 'allOff'], true], 0.3, 0.8],
    },
  });
  map.addLayer({
    id: OVERLAP_ID,
    type: 'line',
    source: SOURCE_ID,
    filter: ['==', ['get', 'overlap'], true],
    paint: { 'line-color': SCENERY_COVERAGE_COLORS.overlap, 'line-width': 2.5 },
  });
}

/** Outlines the tiles the pilot picked, above the coverage squares. */
export function setSceneryPickedTiles(map: maplibregl.Map, tiles: string[]): void {
  if (!map.getStyle()) return;
  safeAddGeoJSONSource(map, PICKED_SOURCE_ID, tilesGeoJSON(tiles));
  if (map.getLayer(PICKED_FILL_ID)) return;
  map.addLayer({
    id: PICKED_FILL_ID,
    type: 'fill',
    source: PICKED_SOURCE_ID,
    paint: { 'fill-color': PICKED_COLOR, 'fill-opacity': 0.25 },
  });
  map.addLayer({
    id: PICKED_OUTLINE_ID,
    type: 'line',
    source: PICKED_SOURCE_ID,
    paint: { 'line-color': PICKED_COLOR, 'line-width': 2.5 },
  });
}

/** Marks the airports of the pack on show, each with its code. */
export function setSceneryPackAirports(
  map: maplibregl.Map,
  airports: GeoJSON.FeatureCollection<GeoJSON.Point>,
  theme: BasemapTheme
): void {
  if (!map.getStyle()) return;
  safeAddGeoJSONSource(map, AIRPORTS_SOURCE_ID, airports);
  const ink = theme === 'light' ? '#111827' : '#FFFFFF';
  const halo = theme === 'light' ? '#FFFFFF' : '#111827';
  if (map.getLayer(AIRPORTS_DOT_ID)) {
    map.setPaintProperty(AIRPORTS_DOT_ID, 'circle-stroke-color', halo);
    map.setPaintProperty(AIRPORTS_LABEL_ID, 'text-color', ink);
    map.setPaintProperty(AIRPORTS_LABEL_ID, 'text-halo-color', halo);
    return;
  }
  map.addLayer({
    id: AIRPORTS_DOT_ID,
    type: 'circle',
    source: AIRPORTS_SOURCE_ID,
    paint: {
      'circle-radius': 4,
      'circle-color': SCENERY_COVERAGE_COLORS.airport,
      'circle-stroke-color': halo,
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: AIRPORTS_LABEL_ID,
    type: 'symbol',
    source: AIRPORTS_SOURCE_ID,
    layout: {
      'text-field': ['get', 'icao'],
      'text-font': labelFont(map, 'bold'),
      'text-size': 11,
      'text-offset': [0, 1.1],
      'text-anchor': 'top',
    },
    paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.5 },
  });
}

export function removeSceneryCoverageLayer(map: maplibregl.Map): void {
  if (!map.getStyle()) return;
  removeLayersAndSource(map, AIRPORTS_DOT_ID, AIRPORTS_SOURCE_ID, [AIRPORTS_LABEL_ID]);
  removeLayersAndSource(map, PICKED_FILL_ID, PICKED_SOURCE_ID, [PICKED_OUTLINE_ID]);
  removeLayersAndSource(map, FILL_ID, SOURCE_ID, [OVERLAP_ID, OUTLINE_ID]);
}

/** Popup for one square, from the flat properties MapLibre hands back. */
export function sceneryCoveragePopupHtml(properties: Record<string, unknown>): string | null {
  if (typeof properties.tile !== 'string' || typeof properties.packs !== 'string') return null;
  // Before i18n is ready (tests) the key itself stands in for the text.
  const t = (key: string, options?: Record<string, unknown>) => String(i18n.t(key, options) ?? key);
  const rows: string[] = [
    `<div class="flex items-center gap-2"><span class="font-mono font-bold text-sm">${escapeHtml(properties.tile)}</span><span class="text-muted-foreground text-xs">${escapeHtml(t(`addonManager.coverage.kind.${String(properties.kind)}`))}</span></div>`,
  ];
  if (properties.overlap === true || properties.overlap === 'true') {
    rows.push(
      `<div class="text-destructive text-xs">${escapeHtml(t('addonManager.coverage.overlap'))}</div>`
    );
  }
  if (properties.allOff === true || properties.allOff === 'true') {
    rows.push(
      `<div class="text-muted-foreground text-xs">${escapeHtml(t('addonManager.coverage.allOff'))}</div>`
    );
  }
  for (const pack of properties.packs.split('\n')) {
    rows.push(`<div class="font-mono text-xs truncate">${escapeHtml(pack)}</div>`);
  }
  const more = Number(properties.more);
  if (more > 0) {
    rows.push(
      `<div class="text-muted-foreground text-xs">${escapeHtml(t('addonManager.coverage.more', { count: more }))}</div>`
    );
  }
  return `<div class="bg-card text-foreground border border-border rounded-lg px-3 py-2 space-y-1 max-w-[340px]">${rows.join('')}</div>`;
}
