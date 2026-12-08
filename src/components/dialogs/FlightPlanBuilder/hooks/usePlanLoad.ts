import { useCallback, useMemo } from 'react';
import type { BuiltinProfile } from '@/lib/performance/builtin';
import type { FuelPlan } from '@/lib/performance/fuelPlan';
import type { ResolvedAircraft } from '@/lib/performance/planAircraft';
import {
  type PlanWeights,
  planWeights,
  tankPercentagesForFuel,
  weightLimitsFor,
} from '@/lib/performance/weights';
import { useLaunchStore } from '@/stores/launchStore';
import type { Pounds } from '@/types/units';

export interface PlanLoad {
  /** Zero fuel, takeoff and landing weights; null unless Flight setup has the plan's type. */
  weights: PlanWeights | null;
  /** Fills Flight setup's tanks with the block fuel; null when its aircraft is another type. */
  loadFuel: (() => void) | null;
  /** The Flight setup aircraft when it is another type than the plan's. */
  otherSetupAircraft: string | null;
}

/**
 * What the plan means for the aircraft Flight setup will launch: its payload weighed with the
 * planned fuel, and the block fuel put in its tanks. Only when it is the plan's type.
 */
export function usePlanLoad(
  aircraft: ResolvedAircraft | null,
  fuel: FuelPlan | null,
  builtin: BuiltinProfile | undefined
): PlanLoad {
  const setup = useLaunchStore((s) => s.selectedAircraft);
  const payloadWeights = useLaunchStore((s) => s.payloadWeights);
  const same = !!setup && !!aircraft && setup.icao.trim().toUpperCase() === aircraft.icao;

  const weights = useMemo(() => {
    // The payload is set on the Flight setup aircraft, so another type has none to weigh.
    if (!fuel || !same) return null;
    const limits = weightLimitsFor(setup, builtin?.limits ?? null);
    const payloadLbs = payloadWeights.reduce((sum, w) => sum + w, 0);
    return planWeights(limits, payloadLbs as Pounds, fuel);
  }, [fuel, same, setup, payloadWeights, builtin]);

  const fill = useCallback(() => {
    if (!setup || !fuel) return;
    useLaunchStore.setState({ tankPercentages: tankPercentagesForFuel(setup, fuel.blockFuelLbs) });
  }, [setup, fuel]);

  return {
    weights,
    loadFuel: same && fuel ? fill : null,
    otherSetupAircraft: setup && aircraft && !same ? setup.name : null,
  };
}
