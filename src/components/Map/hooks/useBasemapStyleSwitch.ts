import { useEffect, useRef } from 'react';
import { getBasemapTheme } from '@/lib/map/basemapTheme';
import { withImageryFallback } from '@/lib/map/imageryFallback';
import { resolveMapStyleArg } from '@/lib/map/tileUrlToStyle';
import { applyNetworkAtcTheme } from '../layers/dynamic/NetworkAtcLayer';
import { applyNavLayerTheme } from '../layers/navigation/navTheme';
import { applyAirportTheme } from '../layers/world/AirportsLayer';
import { makePreserveCustomStyle } from '../utils/globeUtils';
import type { MapRef } from './useMapSetup';

/**
 * Swap the basemap when the style setting changes. `transformStyle` carries every custom
 * source and layer into the new basemap, avoiding the nuke-and-re-add cascade; the overlay
 * colors are re-applied for the new theme once the style has loaded.
 */
export function useBasemapStyleSwitch(mapRef: MapRef, mapStyleUrl: string): void {
  const previousStyleUrlRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Skip if this is the initial render or style URL hasn't changed
    if (previousStyleUrlRef.current === null) {
      previousStyleUrlRef.current = mapStyleUrl;
      return;
    }

    if (previousStyleUrlRef.current === mapStyleUrl) {
      return;
    }

    previousStyleUrlRef.current = mapStyleUrl;

    map.setStyle(withImageryFallback(resolveMapStyleArg(mapStyleUrl)), {
      transformStyle: makePreserveCustomStyle(map),
    });

    // `style.load` fires once after setStyle finishes restoring sources/layers via
    // transformStyle; at that point the airport layers exist again and setPaintProperty is safe.
    map.once('style.load', () => {
      const theme = getBasemapTheme(mapStyleUrl);
      applyAirportTheme(map, theme);
      applyNetworkAtcTheme(map, theme);
      applyNavLayerTheme(map, theme);
    });
  }, [mapStyleUrl, mapRef]);
}
