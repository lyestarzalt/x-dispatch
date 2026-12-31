import { useEffect, useMemo, useState } from 'react';
import { windForSocks } from '@/lib/airportBuildings/fieldObjects';
import { airportBuildingsArea } from '@/lib/map/basemapBuildings';
import logger from '@/lib/utils/loggerRenderer';
import { useAirportBuildingScene } from '@/queries/useAirportBuildings';
import { useVatsimMetarQuery } from '@/queries/useVatsimMetarQuery';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import { useSolarStore } from '@/stores/solarStore';
import { setGatesCovered } from '../layers/airport/GateLayer';
import { setBasemapBuildingsLeftOut } from '../layers/world/BasemapBuildingsLayer';
import { isStyleReadyForLayerUpdates } from './styleReadiness';
import type { MapRef } from './useMapSetup';

interface UseAirportBuildingsSyncOptions {
  mapRef: MapRef;
}

/**
 * Keeps the open airport's buildings on the map while their switch is on, as X-Plane builds
 * them. Nothing stands in for them while they are read: a plain block the size of a model's
 * outline covered the stands beside a long concourse.
 */
export function useAirportBuildingsSync({ mapRef }: UseAirportBuildingsSyncOptions): void {
  const enabled = useMapStore((s) => s.airportBuildingsEnabled);
  const airport = useAppStore((s) => s.selectedAirportData);
  const target = useMemo(
    () =>
      airport
        ? { icao: airport.id, latitude: airport.latitude, longitude: airport.longitude }
        : null,
    [airport]
  );
  const { data: scene } = useAirportBuildingScene(target, enabled);
  /** The ground the airport takes up, which a basemap's own 3D buildings are kept out of. */
  const area = useMemo(() => (airport ? airportBuildingsArea(airport) : null), [airport]);
  /** The stands, by their number on the map: one behind a building is not drawn through it. */
  const stands = useMemo(
    () =>
      (airport?.startupLocations ?? []).map((stand, id) => ({
        id,
        latitude: stand.latitude,
        longitude: stand.longitude,
      })),
    [airport]
  );
  /** The airport whose buildings are on the map, which then follow the map's clock. */
  const [shown, setShown] = useState<string | null>(null);
  const icao = target?.icao ?? null;
  const textured = shown !== null && shown === icao;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    // three.js comes with the 3D preview's chunk, loaded when a scene first needs drawing.
    const layer = import('../layers/dynamic/AirportBuildingSceneLayer');
    if (!enabled || !icao || !scene) {
      if (map.getStyle()) setBasemapBuildingsLeftOut(map, null);
      void layer.then((module) => {
        if (cancelled) return;
        module.setAirportBuildingSceneCover(map, null);
        setGatesCovered(map, []);
        if (map.getStyle()) module.removeAirportBuildingScene(map);
      });
      return () => {
        cancelled = true;
      };
    }
    let drawing = false;
    /**
     * Puts the buildings on the map when they are not there. It runs now and on every style
     * change: a basemap change drops the layer, whatever the two basemaps' themes are, and
     * brings the new basemap's own 3D buildings with it.
     */
    const keep = (): void => {
      if (cancelled || !mapRef.current || !isStyleReadyForLayerUpdates(map)) return;
      if (area) setBasemapBuildingsLeftOut(map, area);
      if (drawing) return;
      drawing = true;
      void layer
        .then(async (module) => {
          if (cancelled) return;
          module.setAirportBuildingSceneCover(map, stands, (covered) =>
            setGatesCovered(map, covered)
          );
          if (module.airportBuildingSceneShown(map) === icao) return;
          const startedAt = performance.now();
          await module.showAirportBuildingScene(map, icao, scene, useSolarStore.getState().timeMs);
          logger.info(
            `Airport scene ${icao} drawn in ${Math.round(performance.now() - startedAt)}ms`
          );
        })
        .then(() => {
          if (!cancelled) setShown(icao);
        })
        .catch((err: unknown) => {
          logger.warn('Airport buildings could not be drawn', err);
        })
        .finally(() => {
          drawing = false;
        });
    };
    keep();
    map.on('styledata', keep);
    return () => {
      cancelled = true;
      map.off('styledata', keep);
    };
  }, [mapRef, enabled, icao, scene, area, stands]);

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

  // The windsocks stand in the wind of the airport's weather report.
  const { data: metar } = useVatsimMetarQuery(textured ? icao : null);
  const reportedWind = metar?.parsed.wind;
  const windDegrees = reportedWind?.degrees;
  const windSpeed = reportedWind?.speed;
  const windUnit = reportedWind?.unit;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !textured) return;
    const wind =
      windSpeed === undefined || windUnit === undefined
        ? null
        : windForSocks({ degrees: windDegrees, speed: windSpeed, unit: windUnit });
    void import('../layers/dynamic/AirportBuildingSceneLayer').then((module) => {
      if (map.getStyle()) module.setAirportBuildingSceneWind(map, wind);
    });
  }, [mapRef, textured, windDegrees, windSpeed, windUnit]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return () => {
      if (!map.getStyle()) return;
      setBasemapBuildingsLeftOut(map, null);
      void import('../layers/dynamic/AirportBuildingSceneLayer').then((module) => {
        module.setAirportBuildingSceneCover(map, null);
        module.removeAirportBuildingScene(map);
      });
    };
  }, [mapRef]);
}
