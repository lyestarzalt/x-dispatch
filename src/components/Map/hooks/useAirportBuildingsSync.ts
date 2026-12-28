import { useEffect, useMemo, useState } from 'react';
import { buildingsGeoJSON } from '@/lib/airportBuildings/geojson';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import logger from '@/lib/utils/loggerRenderer';
import { useAirportBuildingScene, useAirportBuildings } from '@/queries/useAirportBuildings';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import { useSolarStore } from '@/stores/solarStore';
import {
  addAirportBuildingsLayer,
  removeAirportBuildingsLayer,
} from '../layers/dynamic/AirportBuildingsLayer';
import { runWhenStyleIsReady } from './styleReadiness';
import type { MapRef } from './useMapSetup';

interface UseAirportBuildingsSyncOptions {
  mapRef: MapRef;
  theme: BasemapTheme;
}

/**
 * Keeps the open airport's buildings on the map while their switch is on: plain blocks at
 * once, then the buildings as X-Plane builds them when those have been read. The blocks stay
 * for an airport whose buildings cannot be built.
 */
export function useAirportBuildingsSync({ mapRef, theme }: UseAirportBuildingsSyncOptions): void {
  const enabled = useMapStore((s) => s.airportBuildingsEnabled);
  const airport = useAppStore((s) => s.selectedAirportData);
  const target = useMemo(
    () =>
      airport
        ? { icao: airport.id, latitude: airport.latitude, longitude: airport.longitude }
        : null,
    [airport]
  );
  const { data: buildings } = useAirportBuildings(target, enabled);
  const { data: scene } = useAirportBuildingScene(target, enabled);
  const data = useMemo(() => buildingsGeoJSON(buildings ?? []), [buildings]);
  /** The airport whose textured buildings are on the map, so its blocks can go. */
  const [shown, setShown] = useState<string | null>(null);
  const icao = target?.icao ?? null;
  const textured = shown !== null && shown === icao;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!enabled || !target || textured) {
      if (map.getStyle()) removeAirportBuildingsLayer(map);
      return;
    }
    return runWhenStyleIsReady(map, () => {
      if (!mapRef.current) return;
      addAirportBuildingsLayer(map, data, theme);
    });
  }, [mapRef, enabled, target, data, theme, textured]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    // three.js comes with the 3D preview's chunk, loaded when a scene first needs drawing.
    const layer = import('../layers/dynamic/AirportBuildingSceneLayer');
    if (!enabled || !icao || !scene) {
      void layer.then((module) => {
        if (!cancelled && map.getStyle()) module.removeAirportBuildingScene(map);
      });
      return () => {
        cancelled = true;
      };
    }
    const stop = runWhenStyleIsReady(map, () => {
      void layer
        .then((module) => {
          if (cancelled || !mapRef.current) return undefined;
          return module.showAirportBuildingScene(map, icao, scene, useSolarStore.getState().timeMs);
        })
        .then(() => {
          if (!cancelled) setShown(icao);
        })
        .catch((err: unknown) => {
          logger.warn('Airport buildings could not be drawn', err);
        });
    });
    return () => {
      cancelled = true;
      stop?.();
    };
    // `theme` is here so a basemap change, which drops custom layers, draws the scene again.
  }, [mapRef, enabled, icao, scene, theme]);

  // The buildings follow the map's clock: daylight from the sun, lit windows and lamps at night.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !textured) return;
    return useSolarStore.subscribe((state, prev) => {
      if (state.timeMs === prev.timeMs || !map.getStyle()) return;
      void import('../layers/dynamic/AirportBuildingSceneLayer').then((module) =>
        module.setAirportBuildingSceneTime(map, state.timeMs)
      );
    });
  }, [mapRef, textured]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return () => {
      if (!map.getStyle()) return;
      removeAirportBuildingsLayer(map);
      void import('../layers/dynamic/AirportBuildingSceneLayer').then((module) =>
        module.removeAirportBuildingScene(map)
      );
    };
  }, [mapRef]);
}
