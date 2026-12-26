import { useEffect } from 'react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import { toast } from 'sonner';
import { buildUnitFormatters } from '@/hooks/useUnits';
import { ACHIEVEMENTS } from '@/lib/achievements/definitions';
import { METAL_KEYS, highestLevels } from '@/lib/achievements/levels';
import { metalIndex } from '@/lib/achievements/medalArt';
import type { FlightEditInput } from '@/lib/flightRecorder/flightEdit';
import { cruiseAltitudeFor } from '@/lib/flightplan/profile/cruiseAltitude';
import { builtinProfile } from '@/lib/performance/builtin';
import { givesFuelPlanning } from '@/lib/performance/recorded';
import type { FeetPerMinute } from '@/lib/utils/units';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useFlightRecorderStore } from '@/stores/flightRecorderStore';
import { usePerformanceStore } from '@/stores/performanceStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { EarnedLevel } from '@/types/achievements';

export const flightKeys = {
  all: ['flights'] as const,
  list: ['flights', 'list'] as const,
  detail: (id: string) => ['flights', 'detail', id] as const,
  achievements: ['flights', 'achievements'] as const,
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

/**
 * Achievements and how far each one is. Under the flights key, so it is read
 * again whenever the logbook changes.
 */
export function useAchievementsQuery(enabled = true) {
  return useQuery({
    queryKey: flightKeys.achievements,
    queryFn: () => window.flightsAPI.achievements(),
    staleTime: 30_000,
    enabled,
  });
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

/** Says which achievements the flight that just ended earned, one notice for all of them. */
function announceAchievements(earned: EarnedLevel[]): void {
  const top = highestLevels(earned);
  if (top.length === 0) return;
  const lines = top.map(({ id, level }) => {
    const name = i18n.t(`logbook.achievements.names.${id}`, { defaultValue: id });
    const definition = ACHIEVEMENTS.find((d) => d.id === id);
    if (!definition || definition.levels.length === 1) return name;
    const metal = i18n.t(
      `logbook.achievements.metal.${METAL_KEYS[metalIndex(level, definition.levels.length)]}`
    );
    return i18n.t('logbook.achievements.toast.level', { name, metal });
  });
  toast(i18n.t(`logbook.achievements.toast.${top.length === 1 ? 'one' : 'many'}`), {
    description: lines.join(', '),
    duration: 15_000,
    action: {
      label: i18n.t('logbook.achievements.toast.show'),
      onClick: () => useAppStore.getState().openLogbook('achievements'),
    },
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

  // The recorder splits a flight at the cruise altitude of the plan on the map.
  const planCruiseFt = useFlightPlanStore((s) =>
    s.fmsData ? cruiseAltitudeFor(s.fmsData, s.cruiseAltitude) : null
  );
  useEffect(() => {
    void window.flightsAPI.setPlanCruiseAltitude(planCruiseFt);
  }, [planCruiseFt]);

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
      if (event.type === 'achievements') announceAchievements(event.earned);
      if (event.type === 'flightEnded') {
        const ended = event.flight;
        // The list is read again so it holds the flight that just ended.
        void queryClient
          .fetchQuery({ ...flightsListQuery, staleTime: 0 })
          .then((flights) => {
            const hasProfile = (icao: string) =>
              builtinProfile(icao) !== undefined || icao in usePerformanceStore.getState().profiles;
            if (!givesFuelPlanning(flights, ended, hasProfile)) return;
            toast(
              i18n.t('planBuilder.fuelPlan.measuredNotice', {
                aircraft: ended.aircraft.name ?? ended.aircraft.icao,
              }),
              {
                description: i18n.t('planBuilder.fuelPlan.measuredNoticeHint'),
                duration: 20_000,
                action: {
                  label: i18n.t('planBuilder.fuelPlan.measuredReview'),
                  onClick: () => useAppStore.getState().openSettings('planner'),
                },
              }
            );
          })
          .catch(() => undefined);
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
