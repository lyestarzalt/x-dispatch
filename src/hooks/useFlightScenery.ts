import { useMemo } from 'react';
import type { SceneryEntry } from '@/lib/addonManager/core/types';
import { type FlightScenery, flightScenery } from '@/lib/addonManager/scenery/flightSelection';
import { useFlightPlanStore } from '@/stores/flightPlanStore';

export type { FlightScenery };

/** The scenery the loaded flight plan needs, out of `entries`; null with no plan loaded. */
export function useFlightScenery(entries: SceneryEntry[] | undefined): FlightScenery | null {
  const plan = useFlightPlanStore((s) => s.fmsData);
  return useMemo(() => (entries ? flightScenery(entries, plan) : null), [entries, plan]);
}
