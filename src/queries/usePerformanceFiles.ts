import { useMutation } from '@tanstack/react-query';
import { type LnmperfError, parseLnmperf, writeLnmperf } from '@/lib/performance/lnmperf';
import type { AircraftPerformance } from '@/lib/performance/types';

export type PerformanceImportError = LnmperfError | 'tooLarge' | 'readFailed';

export type PerformanceImport =
  | { ok: true; profile: AircraftPerformance; fileName: string }
  | { ok: false; error: PerformanceImportError; field?: string }
  /** The pilot closed the file dialog. */
  | null;

/** Picks a `.lnmperf` file and reads it into a profile; nothing is saved yet. */
export function useImportPerformanceFile() {
  return useMutation({
    mutationFn: async (): Promise<PerformanceImport> => {
      const file = await window.flightPlanAPI.openPerformanceFile();
      if (!file) return null;
      if (file.error !== null) {
        return { ok: false, error: file.error === 'too_large' ? 'tooLarge' : 'readFailed' };
      }
      const parsed = parseLnmperf(file.content);
      return parsed.ok ? { ...parsed, fileName: file.fileName } : parsed;
    },
  });
}

/** Writes a profile as a `.lnmperf` file where the pilot picks; resolves to the path or null. */
export function useExportPerformanceFile() {
  return useMutation({
    mutationFn: async (profile: AircraftPerformance): Promise<string | null> => {
      const version = await window.appAPI.getVersion();
      const content = writeLnmperf(profile, {
        programName: 'X-Dispatch',
        programVersion: version,
        now: new Date(),
      });
      const stem = profile.name.trim() || profile.aircraftType;
      return window.flightPlanAPI.savePerformanceFile({ fileName: `${stem}.lnmperf`, content });
    },
  });
}
