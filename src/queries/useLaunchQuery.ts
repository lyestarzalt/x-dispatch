import { useCallback } from 'react';
import { keepPreviousData, queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RampPlacement } from '@/lib/aircraftModel/rampEquipment';
import { receiveLarge } from '@/lib/bridge/largeReply';
import type { Aircraft, WeatherPreset } from '@/types/aircraft';
import type { AircraftModel, HangarScene, LiveryPaint } from '@/types/aircraftModel';

export const launchKeys = {
  all: ['launch'] as const,
  aircraftList: ['launch', 'aircraftList'] as const,
  weatherPresets: ['launch', 'weatherPresets'] as const,
  aircraftImage: (path: string) => ['launch', 'aircraftImage', path] as const,
  aircraftModel: (path: string, livery: string, fullTextures: boolean) =>
    ['launch', 'aircraftModel', path, livery, fullTextures] as const,
  aircraftInterior: (path: string, livery: string, fullTextures: boolean) =>
    ['launch', 'aircraftInterior', path, livery, fullTextures] as const,
  liveryPaint: (
    path: string,
    fromLivery: string,
    toLivery: string,
    fullTextures: boolean,
    stems: string[]
  ) => ['launch', 'liveryPaint', path, fromLivery, toLivery, fullTextures, stems] as const,
  hangarScene: ['launch', 'hangarScene'] as const,
  apronScenery: (belt: string) => ['launch', 'apronScenery', belt] as const,
  rampEquipment: (placements: RampPlacement[]) =>
    ['launch', 'rampEquipment', JSON.stringify(placements)] as const,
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
 * the previous model stays (`isPlaceholderData`). `fullTextures` asks for its textures at up to
 * 4096 pixels instead of 2048.
 */
export function useAircraftModel(
  acfPath: string | null,
  liveryName: string,
  fullTextures: boolean
) {
  return useQuery({
    queryKey: launchKeys.aircraftModel(acfPath ?? '', liveryName, fullTextures),
    queryFn: (): Promise<AircraftModel | null> =>
      window.launcherAPI.getAircraftModel(acfPath!, liveryName, fullTextures).then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    enabled: !!acfPath,
    staleTime: Infinity,
    gcTime: 0,
    placeholderData: keepPreviousData,
  });
}

/** How long a livery's paint is kept once nothing shows it: flipping back finds it at once. */
const LIVERY_PAINT_KEPT_MS = 30_000;

function liveryPaintQuery(
  acfPath: string,
  fromLivery: string,
  toLivery: string,
  fullTextures: boolean,
  stems: string[]
) {
  return queryOptions({
    queryKey: launchKeys.liveryPaint(acfPath, fromLivery, toLivery, fullTextures, stems),
    queryFn: (): Promise<LiveryPaint | null> =>
      window.launcherAPI
        .getLiveryPaint(acfPath, fromLivery, toLivery, fullTextures, stems)
        .then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    staleTime: Infinity,
    gcTime: LIVERY_PAINT_KEPT_MS,
  });
}

/**
 * Another livery's textures for the model the 3D preview shows, read with `fromLivery` (see
 * `LiveryPaint`). Keeps the last answer while the next is read, so the paint changes only once
 * the new one is there.
 *
 * @param stems the shown models' texture keys
 */
export function useLiveryPaint(
  acfPath: string | null,
  fromLivery: string,
  toLivery: string,
  fullTextures: boolean,
  stems: string[]
) {
  return useQuery({
    ...liveryPaintQuery(acfPath ?? '', fromLivery, toLivery, fullTextures, stems),
    enabled: !!acfPath && fromLivery !== toLivery && stems.length > 0,
    // Only paint meant for the same model: one laid over another livery would show wrong.
    placeholderData: (previous, query) =>
      query?.queryKey[2] === (acfPath ?? '') &&
      query.queryKey[3] === fromLivery &&
      query.queryKey[5] === fullTextures
        ? previous
        : undefined,
  });
}

/** Reads a livery's paint ahead, so that stepping to it shows at once. */
export function usePrefetchLiveryPaint() {
  const queryClient = useQueryClient();
  return useCallback(
    (
      acfPath: string,
      fromLivery: string,
      toLivery: string,
      fullTextures: boolean,
      stems: string[]
    ) => {
      if (fromLivery === toLivery || stems.length === 0) return;
      void queryClient.prefetchQuery(
        liveryPaintQuery(acfPath, fromLivery, toLivery, fullTextures, stems)
      );
    },
    [queryClient]
  );
}

/**
 * The aircraft's cockpit and cabin, to draw inside the exterior. It is larger than the exterior
 * (twice an A330's), so it is read only once `wanted`: once the exterior is drawn, so the
 * aircraft appears first and the cockpit follows.
 */
export function useAircraftInterior(
  acfPath: string | null,
  liveryName: string,
  fullTextures: boolean,
  wanted: boolean
) {
  return useQuery({
    queryKey: launchKeys.aircraftInterior(acfPath ?? '', liveryName, fullTextures),
    queryFn: (): Promise<AircraftModel | null> =>
      window.launcherAPI
        .getAircraftModel(acfPath!, liveryName, fullTextures, true)
        .then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    enabled: !!acfPath && wanted,
    staleTime: Infinity,
    gcTime: 0,
  });
}

/**
 * X-Plane's own hangar for the 3D preview, read once and kept for the session. Null when the
 * installation has none, and the preview then builds its own.
 */
export function useHangarScene(enabled: boolean) {
  return useQuery({
    queryKey: launchKeys.hangarScene,
    queryFn: (): Promise<HangarScene | null> =>
      window.launcherAPI.getHangarScene().then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

/**
 * What stands outside X-Plane's hangar in the 3D preview (parked aircraft, equipment, trees of
 * the given belt), read once per belt and kept for the session. Null when the installation has
 * none of it.
 */
export function useRampEquipment(placements: RampPlacement[] | null) {
  return useQuery({
    queryKey: launchKeys.rampEquipment(placements ?? []),
    queryFn: (): Promise<AircraftModel | null> =>
      window.launcherAPI.getRampEquipment(placements ?? []).then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    enabled: placements !== null && placements.length > 0,
    staleTime: Infinity,
    gcTime: 60_000,
  });
}

export function useApronScenery(belt: string, enabled: boolean) {
  return useQuery({
    queryKey: launchKeys.apronScenery(belt),
    queryFn: (): Promise<AircraftModel | null> =>
      window.launcherAPI.getApronScenery(belt).then(receiveLarge),
    // A failed read is not tried again: each try reads the whole model once more.
    retry: false,
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}
