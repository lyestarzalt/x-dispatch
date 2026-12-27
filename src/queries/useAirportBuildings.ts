import { useQuery } from '@tanstack/react-query';
import type { AirportScene } from '@/lib/airportBuildings/loadAirportScene';
import type { AirportBuilding } from '@/lib/airportBuildings/types';
import { receiveLarge } from '@/lib/bridge/largeReply';
import type { Degrees } from '@/types/units';

export interface BuildingsAirport {
  icao: string;
  latitude: Degrees;
  longitude: Degrees;
}

/**
 * The buildings X-Plane's own scenery puts on an airport; empty for one a Custom Scenery
 * pack replaces. They change only with an X-Plane update, so one read lasts the session.
 */
export function useAirportBuildings(airport: BuildingsAirport | null, enabled: boolean) {
  return useQuery({
    queryKey: ['airport-buildings', airport?.icao ?? null],
    enabled: enabled && airport !== null,
    staleTime: Infinity,
    queryFn: (): Promise<AirportBuilding[]> =>
      airport
        ? window.airportAPI.getBuildings(airport.icao, airport.latitude, airport.longitude)
        : Promise.resolve([]),
  });
}

/**
 * The same buildings as X-Plane builds them, walls, roofs and textures; null for an airport
 * with none. Tens of megabytes for a hub, so it is let go soon after the airport is left.
 */
export function useAirportBuildingScene(airport: BuildingsAirport | null, enabled: boolean) {
  return useQuery({
    queryKey: ['airport-building-scene', airport?.icao ?? null],
    enabled: enabled && airport !== null,
    staleTime: Infinity,
    gcTime: 30_000,
    queryFn: (): Promise<AirportScene | null> =>
      airport
        ? window.airportAPI
            .getBuildingScene(airport.icao, airport.latitude, airport.longitude)
            .then(receiveLarge)
        : Promise.resolve(null),
  });
}
