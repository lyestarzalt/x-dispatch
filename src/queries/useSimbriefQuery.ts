import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { analyticsFmsFormat } from '@/lib/analytics/buckets';
import type { GenerateOfpRequest } from '@/lib/simbrief/generate';
import { parseDurationSeconds } from '@/lib/simbrief/ofp';
import type { PerformanceRequest } from '@/lib/simbrief/performanceCalc';
import type { SimBriefErrorCode, SimBriefOFP } from '@/types/simbrief';
import { trackEvent } from './useAnalytics';

export const simbriefKeys = {
  all: ['simbrief'] as const,
  latest: (pilotId: string) => ['simbrief', 'latest', pilotId] as const,
};

/** A failed fetch, with the code the UI translates. */
export class SimbriefFetchError extends Error {
  constructor(
    readonly code: SimBriefErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'SimbriefFetchError';
  }
}

/** The main process parses, trims and normalises the OFP; the renderer only reads it. */
async function fetchSimbrief(user: string | null): Promise<SimBriefOFP> {
  const response =
    user === null
      ? await window.simbriefAPI.fetchLatestSignedIn()
      : await window.simbriefAPI.fetchLatest(user);
  if (!response.success) {
    throw new SimbriefFetchError(response.code, response.error);
  }
  return response.data;
}

/**
 * Query for fetching SimBrief flight plan (with caching)
 * Use this when you want automatic caching and refetching
 */
export function useSimbriefQuery(pilotId: string, enabled = false) {
  return useQuery({
    ...simbriefLatestQuery(pilotId),
    enabled: !!pilotId && enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
    retry: 1,
  });
}

/** The latest OFP of a pilot, for callers outside React. */
export const simbriefLatestQuery = (pilotId: string) =>
  queryOptions({
    queryKey: simbriefKeys.latest(pilotId),
    queryFn: () => fetchSimbrief(pilotId),
  });

/** Downloads one SimBrief FMS file into a folder from Settings, and counts the export. */
export async function sendFmsFile({
  format,
  ...args
}: {
  url: string;
  targetDir: string;
  filename: string;
  /** SimBrief download key, for usage stats only. */
  format: string;
}) {
  const result = await window.simbriefAPI.downloadFmsFile(args);
  if (result.success) trackEvent('fms_exported', { format: analyticsFmsFormat(format) });
  return result;
}

/**
 * Mutation for manual fetch (import button)
 * Use this for explicit user-triggered fetches: a Pilot ID or username, or `null` for the
 * pilot signed in to Navigraph. The Settings test button passes
 * `track: false` so a connection check does not count as an import.
 */
export function useSimbriefFetch({ track = true }: { track?: boolean } = {}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: fetchSimbrief,
    onSuccess: (data, user) => {
      if (user !== null) queryClient.setQueryData(simbriefKeys.latest(user), data);
      if (track) trackEvent('simbrief_imported', {});
    },
  });
}

/** SimBrief's aircraft types, read when the dispatch form opens and kept for the day. */
export function useSimbriefAircraft(enabled: boolean) {
  return useQuery({
    queryKey: ['simbrief', 'aircraft'] as const,
    queryFn: async () => {
      const list = await window.simbriefAPI.getAircraft();
      // An empty list is a failed read: throwing keeps it out of the cache so it is tried again.
      if (list.length === 0) throw new Error('SimBrief aircraft list unavailable');
      return list;
    },
    enabled,
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: Infinity,
    retry: 1,
  });
}

/** The signed-in pilot's own airframes; an empty list when signed out. */
export function useSimbriefUserAirframes(signedIn: boolean) {
  return useQuery({
    queryKey: ['simbrief', 'userAirframes'] as const,
    queryFn: () => window.simbriefAPI.getUserAirframes(),
    enabled: signedIn,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
}

/** The signed-in pilot's recent flight plans; an empty list when signed out. */
export function useSimbriefFlightplans(signedIn: boolean) {
  return useQuery({
    queryKey: ['simbrief', 'flightplans'] as const,
    queryFn: () => window.simbriefAPI.getFlightplans(),
    enabled: signedIn,
    staleTime: 60 * 1000,
    retry: false,
  });
}

/** Reads one of the signed-in pilot's flight plans in full, by its ID. */
export function useSimbriefFlightplanFetch() {
  return useMutation({
    retry: false,
    mutationFn: async (id: string): Promise<SimBriefOFP> => {
      const response = await window.simbriefAPI.fetchFlightplan(id);
      if (!response.success) throw new SimbriefFetchError(response.code, response.error);
      return response.data;
    },
  });
}

/** SimBrief's OFP layouts, read when the options open and kept for the day. */
export function useSimbriefLayouts(enabled: boolean) {
  return useQuery({
    queryKey: ['simbrief', 'layouts'] as const,
    queryFn: () => window.simbriefAPI.getLayouts(),
    enabled,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 1,
  });
}

/** SimBrief's takeoff or landing calculator: one call per click, never retried. */
export function useSimbriefPerformance() {
  return useMutation({
    retry: false,
    mutationFn: async (request: PerformanceRequest): Promise<Record<string, unknown>> => {
      const response = await window.simbriefAPI.calculatePerformance(request);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}

/**
 * Generates an OFP on the signed-in pilot's SimBrief account. SimBrief's terms: one
 * generation per click on a Generate button, so this is only ever called from one and is
 * never retried.
 */
export function useGenerateOfp() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    // The new OFP belongs in the list of recent flight plans.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['simbrief', 'flightplans'] }),
    mutationFn: async (request: GenerateOfpRequest): Promise<SimBriefOFP> => {
      const response = await window.simbriefAPI.generate(request);
      if (!response.success) throw new SimbriefFetchError(response.code, response.error);
      return response.data;
    },
  });
}

/**
 * Mutation for downloading a SimBrief-generated FMS file to a configured target folder.
 * Call once per (target, OFP) pair. No caching — each click is a fresh download.
 */
export function useDownloadFmsFile() {
  return useMutation({ mutationFn: sendFmsFile });
}

/**
 * Get route coordinates from SimBrief data
 */
export function getRouteCoordinates(data: SimBriefOFP): [number, number][] {
  return data.navlog.map((fix) => [parseFloat(fix.pos_long), parseFloat(fix.pos_lat)]);
}

/**
 * Format a SimBrief duration ("13:17:31", or seconds) as "13h 17m".
 */
export function formatFlightTime(duration: string | number): string {
  const secs = parseDurationSeconds(duration);
  if (secs === null) return '—';
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  return `${hours}h ${mins}m`;
}
