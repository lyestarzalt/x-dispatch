import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DdsPixels } from '@/lib/aircraftModel/dds';

/**
 * Gives a loader for X-Plane's ground textures by name (`asphalt_2b`, `grass`), each read
 * from the X-Plane folder once a session; null for one X-Plane does not have.
 */
export function useSurfaceTextureLoader(): (name: string) => Promise<DdsPixels | null> {
  const client = useQueryClient();
  return useCallback(
    (name: string) =>
      client.fetchQuery({
        queryKey: ['surface-texture', name],
        staleTime: Infinity,
        gcTime: Infinity,
        queryFn: () => window.airportAPI.getSurfaceTexture(name),
      }),
    [client]
  );
}
