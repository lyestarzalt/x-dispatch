import { useCallback } from 'react';
import { useMapStore } from '@/stores/mapStore';
import type { NavLayerVisibility } from '@/types/layers';
import { firLayer } from '../layers/navigation';
import type { MapRef } from './useMapSetup';
import { applyNavVisibilityChange } from './useNavLayerSync';

/** Flip one nav layer in the store and on the map in the same call, so the toggle feels instant. */
export function useNavLayerToggle(mapRef: MapRef): (layer: keyof NavLayerVisibility) => void {
  const navVisibility = useMapStore((s) => s.navVisibility);
  const toggleNavLayer = useMapStore((s) => s.toggleNavLayer);
  return useCallback(
    (layer: keyof NavLayerVisibility) => {
      toggleNavLayer(layer);
      const newVisibility = { ...navVisibility, [layer]: !navVisibility[layer] };

      const map = mapRef.current;
      if (map) {
        applyNavVisibilityChange(map, layer, newVisibility);
        if (layer === 'airspaces') {
          firLayer.setVisibility(map, newVisibility.airspaces);
        }
      }
    },
    [mapRef, toggleNavLayer, navVisibility]
  );
}
