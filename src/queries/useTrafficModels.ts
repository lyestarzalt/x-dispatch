import { useMemo } from 'react';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { receiveLarge } from '@/lib/bridge/largeReply';
import type { ModelMatch } from '@/lib/trafficModels/matchModel';
import type { TrafficModel, WantedModel } from '@/lib/trafficModels/types';

const matchKey = ([type, airline]: WantedModel) => ['traffic-model-match', type, airline ?? ''];

/**
 * The model the pilot's installed packages have for each aircraft type and airline; null for
 * one they lack. Each pair is asked once a session, all the new ones in a single call.
 */
async function matchTrafficModels(
  client: QueryClient,
  wanted: readonly WantedModel[]
): Promise<(ModelMatch | null)[]> {
  const unknown = wanted.filter((pair) => client.getQueryState(matchKey(pair)) === undefined);
  if (unknown.length > 0) {
    const found = await window.airportAPI.matchTrafficModels(unknown);
    unknown.forEach((pair, i) => client.setQueryData(matchKey(pair), found[i] ?? null));
  }
  return wanted.map((pair) => client.getQueryData<ModelMatch | null>(matchKey(pair)) ?? null);
}

export interface TrafficModelLoader {
  match: (wanted: readonly WantedModel[]) => Promise<(ModelMatch | null)[]>;
  /** One model by its key (`trafficModelKey`); null when it cannot be read. */
  load: (key: string) => Promise<TrafficModel | null>;
}

/** Looks up and reads the aircraft models online traffic is drawn with. */
export function useTrafficModelLoader(): TrafficModelLoader {
  const client = useQueryClient();
  return useMemo(
    () => ({
      match: (wanted) => matchTrafficModels(client, wanted),
      load: (key) =>
        client.fetchQuery({
          queryKey: ['traffic-model', key],
          staleTime: Infinity,
          // The map keeps what it draws; the bytes here are only in transit.
          gcTime: 0,
          queryFn: () => window.airportAPI.getTrafficModel(key).then(receiveLarge),
        }),
    }),
    [client]
  );
}
