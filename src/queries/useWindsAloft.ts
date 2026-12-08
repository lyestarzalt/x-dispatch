import { useQuery } from '@tanstack/react-query';
import type { LatLon } from '@/lib/flightplan/builder/geometry';
import { type WindSample, parseWindsAloft } from '@/lib/performance/windsAloft';

/** Forecast hours move slowly; one fetch per route serves the planning session. */
const WINDS_STALE_MS = 30 * 60 * 1000;

/** The forecast upper winds at the points, for the hour nearest now. */
export function useWindsAloft(points: LatLon[], enabled: boolean) {
  const key = points.map((p) => `${p.latitude},${p.longitude}`).join(';');
  return useQuery({
    queryKey: ['winds-aloft', key],
    enabled: enabled && points.length > 0,
    staleTime: WINDS_STALE_MS,
    retry: 1,
    queryFn: async (): Promise<WindSample[]> => {
      const response = await window.flightPlanAPI.fetchWindsAloft(points);
      if (!response.data) throw new Error(response.error ?? 'No winds aloft');
      const samples = parseWindsAloft(response.data, new Date());
      if (!samples) throw new Error('Winds aloft reply was not a forecast');
      return samples;
    },
  });
}
