import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AircraftPerformance } from '@/lib/performance/types';

/** A profile the pilot entered, edited or imported; it takes the place of a built-in one. */
export interface PilotProfile {
  profile: AircraftPerformance;
  /** Epoch ms of the last save. */
  updatedAt: number;
}

interface PerformanceState {
  /** By ICAO type, upper case. */
  profiles: Record<string, PilotProfile>;
  saveProfile: (profile: AircraftPerformance, now?: number) => void;
  /** Back to the built-in profile, or to none. */
  removeProfile: (icaoType: string) => void;
}

export const usePerformanceStore = create<PerformanceState>()(
  persist(
    (set) => ({
      profiles: {},
      saveProfile: (profile, now = Date.now()) =>
        set((state) => {
          const icao = profile.aircraftType.trim().toUpperCase();
          return {
            profiles: {
              ...state.profiles,
              [icao]: { profile: { ...profile, aircraftType: icao }, updatedAt: now },
            },
          };
        }),
      removeProfile: (icaoType) =>
        set((state) => {
          const icao = icaoType.trim().toUpperCase();
          if (!(icao in state.profiles)) return state;
          const { [icao]: _removed, ...rest } = state.profiles;
          return { profiles: rest };
        }),
    }),
    {
      name: 'aircraft-performance-store',
      // v1: the pilot's own profiles by ICAO type.
      version: 1,
      partialize: (state) => ({ profiles: state.profiles }),
    }
  )
);
