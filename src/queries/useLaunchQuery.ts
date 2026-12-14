import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import type { Aircraft, WeatherPreset } from '@/types/aircraft';
import type { AircraftModel, HangarScene } from '@/types/aircraftModel';

export const launchKeys = {
  all: ['launch'] as const,
  aircraftList: ['launch', 'aircraftList'] as const,
  weatherPresets: ['launch', 'weatherPresets'] as const,
  aircraftImage: (path: string) => ['launch', 'aircraftImage', path] as const,
  aircraftModel: (path: string, livery: string) =>
    ['launch', 'aircraftModel', path, livery] as const,
  hangarScene: ['launch', 'hangarScene'] as const,
};

/** The installed aircraft, scanned from the X-Plane folder. */
export const aircraftListQuery = queryOptions({
  queryKey: launchKeys.aircraftList,
  queryFn: async (): Promise<Aircraft[]> => {
    const result = await window.launcherAPI.scanAircraft();
    return result.success ? result.aircraft : [];
  },
  staleTime: 0,
});

export function useAircraftList(enabled: boolean = true) {
  return useQuery({ ...aircraftListQuery, enabled });
}

export function useWeatherPresets(enabled: boolean = true) {
  return useQuery({
    queryKey: launchKeys.weatherPresets,
    queryFn: (): Promise<WeatherPreset[]> => window.launcherAPI.getWeatherPresets(),
    enabled,
    staleTime: Infinity,
  });
}

export function useAircraftImage(imagePath: string | null) {
  return useQuery({
    queryKey: launchKeys.aircraftImage(imagePath ?? ''),
    queryFn: () => window.launcherAPI.getAircraftImage(imagePath!),
    enabled: !!imagePath,
    staleTime: Infinity,
  });
}

/**
 * The aircraft's exterior for the 3D preview, with one livery's textures. A model runs to tens of
 * megabytes, so it is dropped as soon as nothing shows it. While another livery or aircraft loads,
 * the previous model stays (`isPlaceholderData`).
 */
export function useAircraftModel(acfPath: string | null, liveryName: string) {
  return useQuery({
    queryKey: launchKeys.aircraftModel(acfPath ?? '', liveryName),
    queryFn: (): Promise<AircraftModel | null> =>
      window.launcherAPI.getAircraftModel(acfPath!, liveryName),
    enabled: !!acfPath,
    staleTime: Infinity,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
}

/**
 * X-Plane's own hangar for the 3D preview, read once and kept for the session. Null when the
 * installation has none, and the preview then builds its own.
 */
export function useHangarScene(enabled: boolean) {
  return useQuery({
    queryKey: launchKeys.hangarScene,
    queryFn: (): Promise<HangarScene | null> => window.launcherAPI.getHangarScene(),
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}
