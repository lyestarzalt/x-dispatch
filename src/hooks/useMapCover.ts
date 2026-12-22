import { useEffect, useSyncExternalStore } from 'react';
import { coverMap, isMapSeen, onMapSeenChange } from '@/lib/map/mapSeen';

/**
 * Covers the map while `open`: a full-screen dialog calls it so the map's frame loops stop
 * behind it (see `lib/map/mapSeen.ts`).
 */
export function useCoverMap(open: boolean): void {
  useEffect(() => (open ? coverMap() : undefined), [open]);
}

/** Whether anyone can see the map, as React state. */
export function useMapSeen(): boolean {
  return useSyncExternalStore(onMapSeenChange, isMapSeen, () => true);
}
