import { useEffect } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import { buildUnitFormatters } from '@/hooks/useUnits';
import type { FlightEditInput } from '@/lib/flightRecorder/flightEdit';
import type { FeetPerMinute } from '@/lib/utils/units';
import { useFlightRecorderStore } from '@/stores/flightRecorderStore';
import { useSettingsStore } from '@/stores/settingsStore';

export const flightKeys = {
  all: ['flights'] as const,
  list: ['flights', 'list'] as const,
  detail: (id: string) => ['flights', 'detail', id] as const,
};

/** The logbook list, for callers outside React. */
export const flightsListQuery = queryOptions({
  queryKey: flightKeys.list,
  queryFn: () => window.flightsAPI.list(),
  staleTime: 30_000,
});

/** One recorded flight with its landings, for callers outside React. */
export const flightDetailQuery = (id: string) =>
  queryOptions({
    queryKey: flightKeys.detail(id),
    queryFn: () => window.flightsAPI.get(id),
    staleTime: 10_000,
  });

export function useFlightsQuery(enabled = true) {
  return useQuery({ ...flightsListQuery, enabled });
}

export function useFlightDetailQuery(id: string | null) {
  return useQuery({ ...flightDetailQuery(id ?? ''), enabled: id !== null });
}

export function useDeleteFlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => window.flightsAPI.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flightKeys.all }),
  });
}

export function useUpdateFlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FlightEditInput }) =>
      window.flightsAPI.update(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flightKeys.all }),
  });
}

export function useCreateFlight() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: FlightEditInput) => window.flightsAPI.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flightKeys.all }),
  });
}

export function useExportFlightsCsv() {
  return useMutation({ mutationFn: () => window.flightsAPI.exportCsv() });
}

export function useImportFlightsCsv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => window.flightsAPI.importCsv(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flightKeys.all }),
  });
}

export function useClearFlights() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => window.flightsAPI.clear(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: flightKeys.all }),
  });
}

/**
 * Keeps the renderer's recorder mirror in sync with the main process and
 * refreshes the logbook when a flight changes. Mount once, next to the
 * plane state stream.
 */
export function useFlightRecorderStream(): void {
  const queryClient = useQueryClient();
  const recording = useSettingsStore((s) => s.flights.recording);

  useEffect(() => {
    void window.flightsAPI.setEnabled(recording);
  }, [recording]);

  useEffect(() => {
    const { setLive, applyEvent } = useFlightRecorderStore.getState();
    let cancelled = false;
    void window.flightsAPI.liveState().then((live) => {
      if (!cancelled) setLive(live);
    });
    const unsubscribe = window.flightsAPI.onEvent((event) => {
      applyEvent(event);
      if (
        event.type === 'landing' &&
        document.hidden &&
        useSettingsStore.getState().flights.landingNotification
      ) {
        // The user is in the sim or the app is minimized: surface the report
        // through the OS so the moment isn't missed.
        const units = buildUnitFormatters(useSettingsStore.getState().map.units, i18n.t);
        const rate = units.verticalSpeed(event.report.touchdownRateFpm as FeetPerMinute);
        const rating = i18n.t(`landing.rating.${event.report.rating}`);
        const notification = new Notification(i18n.t('landing.title'), {
          body: `${rate} · ${rating}`,
          silent: true,
        });
        notification.onclick = () => window.focus();
      }
      if (event.type !== 'track' && event.type !== 'phase') {
        void queryClient.invalidateQueries({ queryKey: flightKeys.all });
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [queryClient]);
}
