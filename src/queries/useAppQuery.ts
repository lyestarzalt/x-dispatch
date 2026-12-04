import { useEffect } from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ATCController, ResolvedAirportProcedures } from '@/types/navigation';

export const appKeys = {
  all: ['app'] as const,
  version: ['app', 'version'] as const,
  xplanePath: ['app', 'xplanePath'] as const,
  loadingStatus: ['app', 'loadingStatus'] as const,
  logPath: ['app', 'logPath'] as const,
  configPath: ['app', 'configPath'] as const,
  installations: ['app', 'installations'] as const,
  activeInstallation: ['app', 'activeInstallation'] as const,
  cliFlags: ['app', 'cliFlags'] as const,
  airportMetadata: (icao: string) => ['app', 'airportMetadata', icao] as const,
  atcControllers: (icao: string) => ['app', 'atcControllers', icao] as const,
  allProcedures: ['app', 'procedures'] as const,
  procedures: (icao: string) => ['app', 'procedures', icao] as const,
};

export function useAppVersion() {
  return useQuery({
    queryKey: appKeys.version,
    queryFn: () => window.appAPI.getVersion(),
    staleTime: Infinity,
  });
}

/** The generated third-party licence list; static for the life of the process. */
export function useThirdPartyNotices(enabled = true) {
  return useQuery({
    queryKey: ['app', 'thirdPartyNotices'] as const,
    queryFn: () => window.appAPI.getThirdPartyNotices(),
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function useXPlanePath() {
  return useQuery({
    queryKey: appKeys.xplanePath,
    queryFn: () => window.xplaneAPI.getPath(),
    staleTime: Infinity,
  });
}

export function useLoadingStatus() {
  return useQuery({
    queryKey: appKeys.loadingStatus,
    queryFn: () => window.appAPI.getLoadingStatus(),
    staleTime: 5 * 60 * 1000,
  });
}

interface AirportMetadata {
  transitionAlt: number | null;
  transitionLevel: string | null;
  longestRunway: number | null;
}

export function useAirportMetadata(icao: string | null) {
  return useQuery({
    queryKey: appKeys.airportMetadata(icao ?? ''),
    queryFn: async (): Promise<AirportMetadata | null> => {
      if (!icao) return null;
      const meta = await window.navAPI.getAirportMetadata(icao);
      if (!meta) return null;
      return {
        transitionAlt: meta.transitionAlt,
        transitionLevel: meta.transitionLevel,
        longestRunway: meta.longestRunway,
      };
    },
    enabled: !!icao,
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * The ATC facilities relevant to an airport: its own tower/TRACON links plus
 * the sectors whose polygon contains it. Selection happens in the main
 * process (`selectAtcForAirport`).
 */
export function useAirportATC(icao: string | null, lat: number | null, lon: number | null) {
  return useQuery({
    queryKey: appKeys.atcControllers(icao ?? ''),
    queryFn: (): Promise<ATCController[]> => window.navAPI.getATCForAirport(icao!, lat!, lon!),
    enabled: !!icao && lat !== null && lon !== null,
    staleTime: 10 * 60 * 1000,
  });
}

/** An airport's SIDs, STARs and approaches, already placed on the map's coordinates. */
export const airportProceduresQuery = (icao: string) =>
  queryOptions({
    queryKey: appKeys.procedures(icao),
    queryFn: (): Promise<ResolvedAirportProcedures | null> => {
      if (!icao) return Promise.resolve(null);
      return window.navAPI.getAirportProcedures(icao);
    },
    staleTime: 10 * 60 * 1000,
  });

export function useAirportProcedures(icao: string | null) {
  const queryClient = useQueryClient();
  // The first US airport of a cycle starts the FAA chart download; its labels arrive after.
  useEffect(
    () =>
      window.navAPI.onFaaChartsUpdated(() => {
        void queryClient.invalidateQueries({ queryKey: appKeys.allProcedures });
      }),
    [queryClient]
  );
  return useQuery({ ...airportProceduresQuery(icao ?? ''), enabled: !!icao });
}

export function useInstallations() {
  return useQuery({
    queryKey: appKeys.installations,
    queryFn: () => window.xplaneAPI.getInstallations(),
    staleTime: Infinity,
  });
}

export function useActiveInstallation() {
  return useQuery({
    queryKey: appKeys.activeInstallation,
    queryFn: () => window.xplaneAPI.getActiveInstallation(),
    staleTime: Infinity,
  });
}

export function useLogPath() {
  return useQuery({
    queryKey: appKeys.logPath,
    queryFn: () => window.appAPI.getLogPath(),
    staleTime: Infinity,
  });
}

export function useConfigPath() {
  return useQuery({
    queryKey: appKeys.configPath,
    queryFn: () => window.appAPI.getConfigPath(),
    staleTime: Infinity,
  });
}

export function useCliFlags() {
  return useQuery({
    queryKey: appKeys.cliFlags,
    queryFn: () => window.appAPI.getCliFlags(),
    staleTime: Infinity,
  });
}
