/**
 * The aircraft the plan is flown with and its performance: the profile with the pilot's fuel
 * policy when its type has one, and the gradients the vertical profile is drawn with. The
 * planner and the profile strip both read it, so their TOC, TOD and times agree.
 */
import { useMemo } from 'react';
import { CLASS_PERFORMANCE, type ProfilePerformance } from '@/lib/flightplan/profile/routeProfile';
import { type BuiltinProfile, builtinProfile } from '@/lib/performance/builtin';
import { profilePerformanceOf } from '@/lib/performance/fuelPlan';
import {
  type ResolvedAircraft,
  planningClassOf,
  resolvePlanAircraft,
  withPlanningPolicy,
} from '@/lib/performance/planAircraft';
import type { AircraftPerformance } from '@/lib/performance/types';
import { useLaunchStore } from '@/stores/launchStore';
import { type PilotProfile, usePerformanceStore } from '@/stores/performanceStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { RangeRingCategory } from '@/types/layers';

export interface PlanPerformance {
  aircraft: ResolvedAircraft | null;
  builtin: BuiltinProfile | undefined;
  /** The pilot's own profile for the type; it wins over the built-in one. */
  pilotProfile: PilotProfile | undefined;
  /** The profile with the pilot's fuel policy; undefined when the type has none. */
  perf: AircraftPerformance | undefined;
  /** The aircraft's gradients and speeds, else those of its class. */
  profilePerf: ProfilePerformance;
  /** Cruise suggestion, alternate range, random routes. */
  cls: RangeRingCategory;
}

export function usePlanPerformance(): PlanPerformance {
  const picked = usePlanBuilderStore((s) => s.planAircraft);
  const aircraftClass = usePlanBuilderStore((s) => s.aircraftClass);
  const simIcao = usePlaneStore((s) => s.state?.icaoType);
  const category = usePlaneStore((s) => s.state?.aircraftCategory);
  const setup = useLaunchStore((s) => s.selectedAircraft);
  const planner = useSettingsStore((s) => s.planner);
  const { reserveMinutes, contingencyPercent, taxiMinutes } = planner;

  const aircraft = useMemo(
    () => resolvePlanAircraft(picked, simIcao, setup),
    [picked, simIcao, setup]
  );
  const builtin = aircraft ? builtinProfile(aircraft.icao) : undefined;
  const pilotProfile = usePerformanceStore((s) =>
    aircraft ? s.profiles[aircraft.icao] : undefined
  );
  const perf = useMemo(() => {
    const policy = { reserveMinutes, contingencyPercent, taxiMinutes };
    const usable = aircraft?.usableFuelLbs ?? null;
    // The pilot's figures are theirs, tanks included when they gave them.
    if (pilotProfile) {
      const own = pilotProfile.profile;
      return withPlanningPolicy(own, null, policy, own.usableFuelLbs > 0 ? null : usable);
    }
    if (builtin)
      return withPlanningPolicy(builtin.profile, builtin.idleFuelFlowLbsPerHour, policy, usable);
    return undefined;
  }, [
    pilotProfile,
    builtin,
    reserveMinutes,
    contingencyPercent,
    taxiMinutes,
    aircraft?.usableFuelLbs,
  ]);
  // A pick sets the class; otherwise it is that of the aircraft followed.
  const cls: RangeRingCategory = aircraftClass ?? planningClassOf(aircraft, setup, category);
  const profilePerf = useMemo(
    () => (perf ? profilePerformanceOf(perf) : CLASS_PERFORMANCE[cls]),
    [perf, cls]
  );

  return { aircraft, builtin, pilotProfile, perf, profilePerf, cls };
}
