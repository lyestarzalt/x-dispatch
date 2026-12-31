import { useQuery } from '@tanstack/react-query';
import type { AirportScene } from '@/lib/airportBuildings/loadAirportScene';
import type { AirportGround } from '@/lib/airportGround/loadAirportGround';
import { receiveLarge } from '@/lib/bridge/largeReply';
import type { Degrees } from '@/types/units';

export interface BuildingsAirport {
  icao: string;
  latitude: Degrees;
  longitude: Degrees;
}

/**
 * An airport's buildings as X-Plane builds them, walls, roofs and textures; null for an airport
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

/**
 * What an airport's scenery tile paints on the ground (aprons, taxiways, lines and signs
 * apt.dat does not list), for X-Plane's own airports and add-on ones. It changes only when scenery
 * does, so one read lasts the session.
 */
export function useAirportGround(airport: BuildingsAirport | null) {
  return useQuery({
    queryKey: ['airport-ground', airport?.icao ?? null],
    enabled: airport !== null,
    staleTime: Infinity,
    queryFn: (): Promise<AirportGround | null> =>
      airport
        ? window.airportAPI
            .getGround(airport.icao, airport.latitude, airport.longitude)
            .then(receiveLarge)
        : Promise.resolve(null),
  });
}
