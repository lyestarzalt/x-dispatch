import { useEffect } from 'react';
import { NAV_GLOBAL_LOADING } from '@/config/navLayerConfig';
import { useMapStore } from '@/stores/mapStore';
import { firLayer } from '../layers/navigation';
import type { MapRef } from './useMapSetup';

/** Load the world's FIR boundaries once the style is in, shown per the airspace switch. */
export function useFirBoundaries(mapRef: MapRef): void {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !NAV_GLOBAL_LOADING.firBoundaries) return;

    const loadFIR = async () => {
      if (!map.isStyleLoaded()) {
        map.once('style.load', loadFIR);
        return;
      }

      try {
        const allAirspaces = await window.navAPI.getAllAirspaces();
        if (allAirspaces.length > 0) {
          await firLayer.add(map, allAirspaces);
          firLayer.setVisibility(map, useMapStore.getState().navVisibility.airspaces);
        }
      } catch (err) {
        window.appAPI.log.error('Failed to load airspaces', err);
      }
    };

    loadFIR();
  }, [mapRef]);
}
