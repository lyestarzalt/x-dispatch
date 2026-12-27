import { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { coverageBounds, coverageTiles } from '@/lib/addonManager/scenery/coverage';
import { effectivePriority } from '@/lib/addonManager/scenery/groups';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import { useSceneryList } from '@/queries/useAddonManager';
import { useXPlanePath } from '@/queries/useAppQuery';
import { useSceneryCoverageStore } from '@/stores/sceneryCoverageStore';
import { sceneryPrefsFor, useSceneryPrefsStore } from '@/stores/sceneryPrefsStore';
import {
  SCENERY_COVERAGE_HIT_LAYER_ID,
  addSceneryCoverageLayer,
  removeSceneryCoverageLayer,
  sceneryCoveragePopupHtml,
} from '../layers/dynamic/SceneryCoverageLayer';
import { runWhenStyleIsReady } from './styleReadiness';
import type { MapRef } from './useMapSetup';

interface UseSceneryCoverageSyncOptions {
  mapRef: MapRef;
  theme: BasemapTheme;
}

/**
 * Shows which one-degree tiles the installed scenery covers while the coverage view is on:
 * every pack, or the one pack picked from its details. The camera moves to the tiles once
 * per view; hovering a square lists its packs.
 */
export function useSceneryCoverageSync({ mapRef, theme }: UseSceneryCoverageSyncOptions): void {
  const visible = useSceneryCoverageStore((s) => s.visible);
  const pack = useSceneryCoverageStore((s) => s.pack);
  const { data: entries } = useSceneryList(visible);
  const { data: xplanePath = null } = useXPlanePath();
  const overrides = useSceneryPrefsStore((s) => sceneryPrefsFor(s, xplanePath)).categoryOverrides;

  const tiles = useMemo(
    () =>
      visible && entries
        ? coverageTiles(entries, (entry) => effectivePriority(entry, overrides), pack)
        : [],
    [visible, entries, overrides, pack]
  );

  /** The view the camera last moved for, so a toggled pack does not move it again. */
  const fittedRef = useRef<string | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!visible) {
      fittedRef.current = null;
      removeSceneryCoverageLayer(map);
      return;
    }
    return runWhenStyleIsReady(map, () => {
      if (!mapRef.current) return;
      addSceneryCoverageLayer(map, tiles, theme);
      const view = pack ?? '*';
      const bounds = coverageBounds(tiles);
      if (bounds && fittedRef.current !== view) {
        fittedRef.current = view;
        map.fitBounds(
          [
            [bounds[0], bounds[1]],
            [bounds[2], bounds[3]],
          ],
          { padding: 80, duration: 1000, maxZoom: 8 }
        );
      }
    });
  }, [mapRef, visible, tiles, theme, pack]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return () => {
      if (map.getStyle()) removeSceneryCoverageLayer(map);
    };
  }, [mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !visible) return;
    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      className: 'airport-popup',
      offset: 12,
    });
    const onMove = (e: maplibregl.MapLayerMouseEvent) => {
      const html = sceneryCoveragePopupHtml(e.features?.[0]?.properties ?? {});
      if (html) popup.setLngLat(e.lngLat).setHTML(html).addTo(map);
    };
    const onLeave = () => popup.remove();
    map.on('mousemove', SCENERY_COVERAGE_HIT_LAYER_ID, onMove);
    map.on('mouseleave', SCENERY_COVERAGE_HIT_LAYER_ID, onLeave);
    return () => {
      map.off('mousemove', SCENERY_COVERAGE_HIT_LAYER_ID, onMove);
      map.off('mouseleave', SCENERY_COVERAGE_HIT_LAYER_ID, onLeave);
      popup.remove();
    };
  }, [mapRef, visible]);
}
