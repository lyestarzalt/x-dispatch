/**
 * The view from the open airport's control tower: a button in the map's column of controls,
 * shown for an airport whose apt.dat gives a tower viewpoint. While it is on the camera stands
 * in the cab, the air is as the airport's weather report says and night is dark.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getBasemapTheme } from '@/lib/map/basemapTheme';
import { nightFactor, sunPosition } from '@/lib/map/solar/solarPosition';
import {
  airColour,
  airExtinctionPerM,
  reportedVisibilityM,
  towerEyeHeightM,
} from '@/lib/towerView/towerView';
import { calculateBearing } from '@/lib/utils/geomath';
import logger from '@/lib/utils/loggerRenderer';
import { useVatsimMetarQuery } from '@/queries/useVatsimMetarQuery';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSolarStore } from '@/stores/solarStore';
import { MapToggleControl, controlIcon } from './mapToggleControl';
import { isStyleReadyForLayerUpdates } from './styleReadiness';
import type { MapRef } from './useMapSetup';

/** lucide `tower-control`. */
const TOWER_SVG = controlIcon(
  '<path d="M18.2 12.27 20 6H4l1.8 6.27a1 1 0 0 0 .95.73h10.5a1 1 0 0 0 .96-.73Z"/><path d="M8 13v9"/><path d="M16 22v-9"/><path d="m9 6 1 7"/><path d="m15 6-1 7"/><path d="M12 6V2"/><path d="M13 2h-2"/>'
);

/**
 * What night leaves of the ground's colours. A dark basemap is night already; a light one and
 * satellite imagery are taken down to moonlight.
 */
const NIGHT_LEFT = {
  dark: [0.55, 0.58, 0.7],
  light: [0.1, 0.12, 0.2],
  satellite: [0.14, 0.16, 0.26],
  custom: [0.14, 0.16, 0.26],
} as const;

export function useTowerViewSync(mapRef: MapRef): void {
  const { t } = useTranslation();
  const control = useRef<MapToggleControl | null>(null);
  const airport = useAppStore((s) => s.selectedAirportData);
  const on = useMapStore((s) => s.towerViewOn);
  const styleUrl = useSettingsStore((s) => s.map.mapStyleUrl);
  const tower = useMemo(() => {
    const at = airport?.towerLocation;
    if (!airport || !at) return null;
    return {
      icao: airport.id,
      latitude: at.latitude,
      longitude: at.longitude,
      eyeM: towerEyeHeightM(at.height),
      bearing: calculateBearing(at.latitude, at.longitude, airport.latitude, airport.longitude),
    };
  }, [airport]);
  const { data: metar } = useVatsimMetarQuery(on && tower ? tower.icao : null);
  const visibilityM = reportedVisibilityM(metar?.parsed);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const button = new MapToggleControl(TOWER_SVG, () => {
      const store = useMapStore.getState();
      store.setTowerViewOn(!store.towerViewOn);
    });
    map.addControl(button, 'bottom-left');
    control.current = button;
    return () => {
      if (map.hasControl(button)) map.removeControl(button);
      control.current = null;
    };
  }, [mapRef]);

  useEffect(() => {
    control.current?.setState(tower !== null, on, on ? t('towerView.leave') : t('towerView.enter'));
  }, [tower, on, t]);

  // The view belongs to one airport: opening another, or none, ends it.
  const icao = tower?.icao ?? null;
  useEffect(() => () => useMapStore.getState().setTowerViewOn(false), [icao]);

  // The camera.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !on || !tower) return;
    let cancelled = false;
    const view = import('../utils/towerView');
    void view
      .then((module) => {
        if (cancelled) return;
        module.viewFromTower(map, tower, () => {
          if (!cancelled) useMapStore.getState().setTowerViewOn(false);
        });
      })
      .catch((err: unknown) => logger.warn('The tower view could not start', err));
    return () => {
      cancelled = true;
      void view.then((module) => module.stopTowerView(map));
    };
  }, [mapRef, on, tower]);

  // The air and the night, which follow the map's clock and the weather report.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !on || !tower) return;
    let cancelled = false;
    // three.js comes with the 3D preview's chunk.
    const layers = Promise.all([
      import('../layers/dynamic/TowerAtmosphereLayer'),
      import('../layers/dynamic/AirportBuildingSceneLayer'),
    ]);
    const keep = (): void => {
      if (cancelled || !mapRef.current || !isStyleReadyForLayerUpdates(map)) return;
      const { altitude } = sunPosition(
        useSolarStore.getState().timeMs,
        tower.latitude,
        tower.longitude
      );
      const night = nightFactor(altitude);
      const colour = airColour(night);
      const left = NIGHT_LEFT[getBasemapTheme(styleUrl)];
      void layers
        .then(([atmosphere, buildings]) => {
          if (cancelled || !map.getStyle()) return;
          atmosphere.setChartLayersHidden(map, true);
          atmosphere.showTowerAtmosphere(map, {
            latitude: tower.latitude,
            longitude: tower.longitude,
            visibilityM,
            colour,
            nightTint: [0, 1, 2].map((i) => 1 + (left[i]! - 1) * night) as [number, number, number],
          });
          buildings.setAirportBuildingSceneAir(map, {
            perMetre: airExtinctionPerM(visibilityM),
            colour,
          });
          // No stand markers to hide behind the buildings: that second drawing is saved.
          buildings.pauseAirportBuildingSceneCover(true);
        })
        .catch((err: unknown) => logger.warn('The tower view could not draw its air', err));
    };
    keep();
    map.on('styledata', keep);
    const unsubscribe = useSolarStore.subscribe((state, prev) => {
      if (state.timeMs !== prev.timeMs) keep();
    });
    return () => {
      cancelled = true;
      map.off('styledata', keep);
      unsubscribe();
      void layers.then(([atmosphere, buildings]) => {
        atmosphere.setChartLayersHidden(map, false);
        atmosphere.removeTowerAtmosphere(map);
        buildings.pauseAirportBuildingSceneCover(false);
        if (map.getStyle()) buildings.setAirportBuildingSceneAir(map, null);
      });
    };
  }, [mapRef, on, tower, visibilityM, styleUrl]);
}
