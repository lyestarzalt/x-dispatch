import { useEffect, useMemo } from 'react';
import { groundGeoJSON } from '@/lib/airportGround/geojson';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import logger from '@/lib/utils/loggerRenderer';
import { useAirportGround } from '@/queries/useAirportBuildings';
import { useAppStore } from '@/stores/appStore';
import {
  addAirportGroundLayer,
  airportGroundShown,
  keepAirportGroundInPlace,
  removeAirportGroundLayer,
} from '../layers/dynamic/AirportGroundLayer';
import { createLinearFeatureGeoJSON } from '../utils/geoJsonFactory';
import { isStyleReadyForLayerUpdates, runWhenStyleIsReady } from './styleReadiness';
import type { MapRef } from './useMapSetup';

interface UseAirportGroundSyncOptions {
  mapRef: MapRef;
  theme: BasemapTheme;
}

/**
 * Keeps what the open airport's scenery tile paints on the ground (aprons, taxiways, lines
 * and signs that apt.dat does not list) on the map, with the airport drawn from apt.dat.
 */
export function useAirportGroundSync({ mapRef, theme }: UseAirportGroundSyncOptions): void {
  const airport = useAppStore((s) => s.selectedAirportData);
  const target = useMemo(
    () =>
      airport
        ? { icao: airport.id, latitude: airport.latitude, longitude: airport.longitude }
        : null,
    [airport]
  );
  const { data: ground } = useAirportGround(target);
  // Only the ground of the airport that is open: the last one's stays in `data` while loading.
  const shown = ground && target ? ground : null;
  const data = useMemo(
    () =>
      shown && shown.polygons.length + shown.lines.length > 0
        ? {
            polygons: groundGeoJSON(shown.polygons),
            lines: createLinearFeatureGeoJSON(shown.lines),
          }
        : null,
    [shown]
  );
  const signs = shown && shown.signs.length > 0 ? shown : null;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!data) {
      if (map.getStyle()) removeAirportGroundLayer(map);
      return;
    }
    const stop = runWhenStyleIsReady(map, () => {
      if (!mapRef.current) return;
      addAirportGroundLayer(map, data.polygons, data.lines);
    });
    /**
     * Runs on every style change. A basemap change can take the ground off the map, whatever
     * the two basemaps' themes are, so it is drawn again when it is gone. The airport's own
     * layers are drawn again for each airport, some after this ground, so it is put back in
     * its place too.
     */
    const keep = (): void => {
      if (!mapRef.current || !isStyleReadyForLayerUpdates(map)) return;
      if (!airportGroundShown(map)) addAirportGroundLayer(map, data.polygons, data.lines);
      keepAirportGroundInPlace(map);
    };
    map.on('styledata', keep);
    return () => {
      stop();
      map.off('styledata', keep);
    };
    // `theme` is here so the ground takes the new basemap's colours.
  }, [mapRef, data, theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    // three.js comes with the 3D preview's chunk, loaded when an airport first has signs.
    if (!signs || !target) {
      void import('../layers/dynamic/AirportGroundSignsLayer').then((module) => {
        if (!cancelled && map.getStyle()) module.removeAirportGroundSigns(map);
      });
      return () => {
        cancelled = true;
      };
    }
    let drawing = false;
    /** Draws the signs when they are not on the map: now, and after any basemap change. */
    const keep = (): void => {
      if (cancelled || drawing || !mapRef.current || !isStyleReadyForLayerUpdates(map)) return;
      drawing = true;
      void import('../layers/dynamic/AirportGroundSignsLayer')
        .then((module) => {
          if (cancelled || !mapRef.current) return undefined;
          return module.showAirportGroundSigns(map, target.icao, signs, target);
        })
        .then(() => {
          if (!cancelled) keepAirportGroundInPlace(map);
        })
        .catch((err: unknown) => {
          logger.warn('Painted ground signs could not be drawn', err);
        })
        .finally(() => {
          drawing = false;
        });
    };
    const stop = runWhenStyleIsReady(map, keep);
    map.on('styledata', keep);
    return () => {
      cancelled = true;
      stop();
      map.off('styledata', keep);
    };
  }, [mapRef, signs, target]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return () => {
      if (!map.getStyle()) return;
      removeAirportGroundLayer(map);
      void import('../layers/dynamic/AirportGroundSignsLayer').then((module) =>
        module.removeAirportGroundSigns(map)
      );
    };
  }, [mapRef]);
}
