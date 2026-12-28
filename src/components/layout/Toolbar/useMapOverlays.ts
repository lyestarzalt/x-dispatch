import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Building2,
  Cloud,
  CloudRain,
  Flashlight,
  Lightbulb,
  type LucideIcon,
  Plane,
  Radar,
  Route,
  Sunrise,
  Waves,
  Wind,
} from 'lucide-react';
import type { AirfieldLightsMode } from '@/lib/airportLights/lightFactor';
import { useMapStore } from '@/stores/mapStore';
import { useSettingsStore } from '@/stores/settingsStore';

const AIRFIELD_LIGHTS_ON: AirfieldLightsMode = 'on';
const AIRFIELD_LIGHTS_OFF: AirfieldLightsMode = 'off';

/** A brand, the same in every language. */
const IVAO = 'IVAO';

export type MapOverlayKey =
  | 'weather'
  | 'clouds'
  | 'sky'
  | 'city'
  | 'ground'
  | 'airfield'
  | 'buildings'
  | 'trail'
  | 'natTracks'
  | 'sim'
  | 'vatsim'
  | 'ivao';

export interface MapOverlay {
  key: MapOverlayKey;
  icon: LucideIcon;
  label: string;
  on: boolean;
  toggle: () => void;
}

/**
 * The map's overlays, in the order of the Layers panel: one list for the
 * panel's tiles and the quick search's switches. NAT tracks are a nav layer,
 * which the map itself switches, so their toggle comes from the caller.
 */
export function useMapOverlays(toggleNatTracks: () => void): MapOverlay[] {
  const { t } = useTranslation();
  const natTracksOn = useMapStore((s) => s.navVisibility.natTracks);
  const vatsimEnabled = useMapStore((s) => s.vatsimEnabled);
  const setVatsimEnabled = useMapStore((s) => s.setVatsimEnabled);
  const ivaoEnabled = useMapStore((s) => s.ivaoEnabled);
  const setIvaoEnabled = useMapStore((s) => s.setIvaoEnabled);
  const weatherRadarEnabled = useMapStore((s) => s.weatherRadarEnabled);
  const setWeatherRadarEnabled = useMapStore((s) => s.setWeatherRadarEnabled);
  const cloudLayerEnabled = useMapStore((s) => s.cloudLayerEnabled);
  const setCloudLayerEnabled = useMapStore((s) => s.setCloudLayerEnabled);
  const flightTrailEnabled = useMapStore((s) => s.flightTrailEnabled);
  const setFlightTrailEnabled = useMapStore((s) => s.setFlightTrailEnabled);
  const airportBuildingsEnabled = useMapStore((s) => s.airportBuildingsEnabled);
  const setAirportBuildingsEnabled = useMapStore((s) => s.setAirportBuildingsEnabled);
  const simTrafficEnabled = useMapStore((s) => s.simTrafficEnabled);
  const setSimTrafficEnabled = useMapStore((s) => s.setSimTrafficEnabled);

  const dynamicSkyEnabled = useSettingsStore((s) => s.graphics.dynamicSky);
  const cityLightsEnabled = useSettingsStore((s) => s.graphics.cityLights);
  const groundWeatherEnabled = useSettingsStore((s) => s.graphics.groundWeather);
  const airfieldLightsOn = useSettingsStore((s) => s.graphics.airfieldLights !== 'off');
  const updateGraphicsSettings = useSettingsStore((s) => s.updateGraphicsSettings);

  return useMemo(
    (): MapOverlay[] => [
      {
        key: 'weather',
        icon: CloudRain,
        label: t('toolbar.weather'),
        on: weatherRadarEnabled,
        toggle: () => setWeatherRadarEnabled(!weatherRadarEnabled),
      },
      {
        key: 'clouds',
        icon: Cloud,
        label: t('toolbar.satelliteClouds'),
        on: cloudLayerEnabled,
        toggle: () => setCloudLayerEnabled(!cloudLayerEnabled),
      },
      {
        key: 'sky',
        icon: Sunrise,
        label: t('toolbar.dynamicSky'),
        on: dynamicSkyEnabled,
        toggle: () => updateGraphicsSettings({ dynamicSky: !dynamicSkyEnabled }),
      },
      {
        key: 'city',
        icon: Lightbulb,
        label: t('toolbar.cityLights'),
        on: cityLightsEnabled,
        toggle: () => updateGraphicsSettings({ cityLights: !cityLightsEnabled }),
      },
      {
        key: 'ground',
        icon: Wind,
        label: t('toolbar.groundWeather'),
        on: groundWeatherEnabled,
        toggle: () => updateGraphicsSettings({ groundWeather: !groundWeatherEnabled }),
      },
      {
        key: 'airfield',
        icon: Flashlight,
        label: t('toolbar.airfieldLights'),
        on: airfieldLightsOn,
        toggle: () =>
          updateGraphicsSettings({
            airfieldLights: airfieldLightsOn ? AIRFIELD_LIGHTS_OFF : AIRFIELD_LIGHTS_ON,
          }),
      },
      {
        key: 'buildings',
        icon: Building2,
        label: t('toolbar.airportBuildings'),
        on: airportBuildingsEnabled,
        toggle: () => setAirportBuildingsEnabled(!airportBuildingsEnabled),
      },
      {
        key: 'trail',
        icon: Route,
        label: t('toolbar.flightTrail'),
        on: flightTrailEnabled,
        toggle: () => setFlightTrailEnabled(!flightTrailEnabled),
      },
      {
        key: 'natTracks',
        icon: Waves,
        label: t('toolbar.natTracks'),
        on: natTracksOn,
        toggle: toggleNatTracks,
      },
      {
        key: 'sim',
        icon: Plane,
        label: t('toolbar.simTraffic'),
        on: simTrafficEnabled,
        toggle: () => setSimTrafficEnabled(!simTrafficEnabled),
      },
      {
        key: 'vatsim',
        icon: Radar,
        label: t('toolbar.vatsim'),
        on: vatsimEnabled,
        toggle: () => setVatsimEnabled(!vatsimEnabled),
      },
      {
        key: 'ivao',
        icon: Radar,
        label: IVAO,
        on: ivaoEnabled,
        toggle: () => setIvaoEnabled(!ivaoEnabled),
      },
    ],
    [
      t,
      toggleNatTracks,
      natTracksOn,
      vatsimEnabled,
      setVatsimEnabled,
      ivaoEnabled,
      setIvaoEnabled,
      weatherRadarEnabled,
      setWeatherRadarEnabled,
      cloudLayerEnabled,
      setCloudLayerEnabled,
      flightTrailEnabled,
      airportBuildingsEnabled,
      setAirportBuildingsEnabled,
      setFlightTrailEnabled,
      simTrafficEnabled,
      setSimTrafficEnabled,
      dynamicSkyEnabled,
      cityLightsEnabled,
      groundWeatherEnabled,
      airfieldLightsOn,
      updateGraphicsSettings,
    ]
  );
}
