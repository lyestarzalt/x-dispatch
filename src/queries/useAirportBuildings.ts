import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AirportScene } from '@/lib/airportBuildings/loadAirportScene';
import { sceneBytes, scenesToForget } from '@/lib/airportBuildings/sceneKeep';
import type { AirportGround } from '@/lib/airportGround/loadAirportGround';
import { receiveLarge } from '@/lib/bridge/largeReply';
import logger from '@/lib/utils/loggerRenderer';
import type { Degrees } from '@/types/units';

export interface BuildingsAirport {
  icao: string;
  latitude: Degrees;
  longitude: Degrees;
}

const SCENE_KEY = 'airport-building-scene';
/** When each airport's scene was last on screen, by a count that only goes up. */
const sceneSeen = new Map<string, number>();
let sceneSeenCount = 0;

/**
 * An airport's buildings as X-Plane builds them, walls, roofs and textures; null for an airport
 * with none. Up to 200 MB for a hub: the scenes of the last airports left are kept within a
 * budget (`scenesToForget`), so going back to one is immediate, and the rest are let go.
 */
export function useAirportBuildingScene(airport: BuildingsAirport | null, enabled: boolean) {
  const client = useQueryClient();
  const icao = enabled ? (airport?.icao ?? null) : null;
  useEffect(() => {
    if (icao) sceneSeen.set(icao, ++sceneSeenCount);
    const kept = client.getQueryCache().findAll({ queryKey: [SCENE_KEY] });
    const forget = scenesToForget(
      kept.flatMap((query) => {
        const code = query.queryKey[1];
        if (typeof code !== 'string') return [];
        return [
          {
            icao: code,
            bytes: sceneBytes((query.state.data as AirportScene | null | undefined) ?? null),
            seenAt: sceneSeen.get(code) ?? 0,
          },
        ];
      }),
      icao
    );
    for (const code of forget) {
      client.removeQueries({ queryKey: [SCENE_KEY, code], exact: true });
      sceneSeen.delete(code);
    }
  }, [client, icao]);
  return useQuery({
    queryKey: [SCENE_KEY, airport?.icao ?? null],
    enabled: enabled && airport !== null,
    staleTime: Infinity,
    // Kept until the budget above says otherwise.
    gcTime: Infinity,
    queryFn: async (): Promise<AirportScene | null> => {
      if (!airport) return null;
      const startedAt = performance.now();
      const scene = await window.airportAPI
        .getBuildingScene(airport.icao, airport.latitude, airport.longitude)
        .then(receiveLarge);
      logger.info(
        `Airport scene ${airport.icao} received in ${Math.round(performance.now() - startedAt)}ms`
      );
      return scene;
    },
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
