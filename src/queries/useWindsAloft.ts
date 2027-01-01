import { queryOptions, useQuery } from '@tanstack/react-query';
import type { LatLon } from '@/lib/flightplan/builder/geometry';
import { type WindSample, parseWindsAloft } from '@/lib/performance/windsAloft';
import type { Milliseconds } from '@/types/units';

/** Forecast hours move slowly; one fetch per route serves the planning session. */
const WINDS_STALE_MS = 30 * 60 * 1000;

const HOUR_MS = 3_600_000;

/**
 * The forecast upper winds at the points, each for the hour nearest the time it is flown
 * over (`timesMs`, one per point); the hour nearest now without times.
 */
export function useWindsAloft(points: LatLon[], enabled: boolean, timesMs?: Milliseconds[]) {
  return useQuery({
    ...windsAloftQuery(points, timesMs),
    enabled: enabled && points.length > 0,
  });
}

/** The same forecast for callers outside React (the assistant's fuel plan). */
export function windsAloftQuery(points: LatLon[], timesMs?: Milliseconds[]) {
  const key = points.map((p) => `${p.latitude},${p.longitude}`).join(';');
  // The forecast is hourly: the same hours are the same winds.
  const hours = (timesMs ?? []).map((ms) => Math.round(ms / HOUR_MS)).join(',');
  return queryOptions({
    queryKey: ['winds-aloft', key, hours],
    staleTime: WINDS_STALE_MS,
    retry: 1,
    queryFn: async (): Promise<WindSample[]> => {
      const response = await window.flightPlanAPI.fetchWindsAloft(points);
      if (!response.data) throw new Error(response.error ?? 'No winds aloft');
      const at = timesMs?.length ? timesMs.map((ms) => new Date(ms)) : new Date();
      const samples = parseWindsAloft(response.data, at);
      if (!samples) throw new Error('Winds aloft reply was not a forecast');
      return samples;
    },
  });
}
