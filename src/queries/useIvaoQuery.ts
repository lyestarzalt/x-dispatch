import { queryOptions, useQuery } from '@tanstack/react-query';
import type { IvaoData, IvaoPilot } from '@/types/ivao';

export type { IvaoPilot, IvaoData };

const ivaoKeys = {
  all: ['ivao'] as const,
  data: ['ivao', 'data'] as const,
};

async function fetchIvaoData(): Promise<IvaoData> {
  const response = await window.airportAPI.fetchIvaoData();
  if (!response.data || response.error) {
    throw new Error(response.error || 'Failed to fetch IVAO data');
  }
  return response.data;
}

/** The feed for callers outside React (the assistant); shares the map layer's cache. */
export const ivaoDataQuery = queryOptions({
  queryKey: ivaoKeys.data,
  queryFn: fetchIvaoData,
  staleTime: 15_000,
});

export function useIvaoQuery(enabled: boolean = false) {
  return useQuery({
    queryKey: ivaoKeys.data,
    queryFn: fetchIvaoData,
    enabled,
    staleTime: 14_000,
    gcTime: 5 * 60 * 1000,
    refetchInterval: enabled ? 15_000 : false,
  });
}
