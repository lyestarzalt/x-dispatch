import { useEffect } from 'react';
import { useSurfaceTextureLoader } from '@/queries/useSurfaceTextures';
import { ensureSurfaceGrainImages } from '../layers/airport/surfaceGrain';
import type { MapRef } from './useMapSetup';

/** Lets the map's runway and pavement layers get X-Plane's ground textures as they need them. */
export function useSurfaceGrainSync(mapRef: MapRef): void {
  const load = useSurfaceTextureLoader();
  useEffect(() => {
    const map = mapRef.current;
    if (map) ensureSurfaceGrainImages(map, load);
  }, [mapRef, load]);
}
