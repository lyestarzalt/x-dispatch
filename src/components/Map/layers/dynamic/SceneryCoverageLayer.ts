/**
 * Installed scenery on the map: one square per one-degree tile, coloured by the heaviest
 * kind of pack that ships it (terrain, overlay, airport). A tile two enabled terrain packs
 * ship is hatched in red, since X-Plane draws only the first. Squares whose packs are all
 * switched off are faint. The hover popup is built from the feature's properties.
 */
import i18n from 'i18next';
import type * as maplibregl from 'maplibre-gl';
import { type CoverageTile, coverageGeoJSON } from '@/lib/addonManager/scenery/coverage';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import { escapeHtml } from '@/lib/utils/escape';
import { removeLayersAndSource, safeAddGeoJSONSource } from '../types';

const SOURCE_ID = 'scenery-coverage-source';
const FILL_ID = 'scenery-coverage-fill';
const OUTLINE_ID = 'scenery-coverage-outline';
const OVERLAP_ID = 'scenery-coverage-overlap';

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

export function removeSceneryCoverageLayer(map: maplibregl.Map): void {
  if (!map.getStyle()) return;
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
