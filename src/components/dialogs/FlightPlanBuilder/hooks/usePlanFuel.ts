import { useMemo } from 'react';
import { profileInputs } from '@/hooks/useRouteProfile';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import { computeRouteProfile } from '@/lib/flightplan/profile/routeProfile';
import { type FuelPlan, planFuel, profilePerformanceOf } from '@/lib/performance/fuelPlan';
import type { AircraftPerformance } from '@/lib/performance/types';
import { tailwindFromSamples, windSamplePoints } from '@/lib/performance/windsAloft';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { useWindsAloft } from '@/queries/useWindsAloft';
import type { EnrichedFlightPlan } from '@/types/fms';
import type { Feet, NauticalMiles } from '@/types/units';

/** Where the plan's winds come from: still air, the forecast, or still air while it fails. */
export type PlanWind = 'off' | 'loading' | 'forecast' | 'failed';

export interface PlanFuelResult {
  fuel: FuelPlan | null;
  wind: PlanWind;
}

/**
 * Time and fuel of the resolved plan for the aircraft's profile, flown along the same
 * vertical profile the strip draws (restrictions included), with the forecast winds aloft
 * when `useWinds` is on; fuel is null without a profile, a resolved plan or a cruise level.
 */
export function usePlanFuel(
  perf: AircraftPerformance | undefined,
  enriched: EnrichedFlightPlan | undefined,
  airports: Airport[],
  cruiseAltitudeFt: Feet | null,
  arrival: PlanEndpoint | null,
  alternate: PlanEndpoint | null,
  useWinds: boolean
): PlanFuelResult {
  const route = useMemo(() => {
    if (!perf || !enriched || !cruiseAltitudeFt) return null;
    const profile = computeRouteProfile(
      profileInputs(enriched, airports),
      cruiseAltitudeFt,
      profilePerformanceOf(perf)
    );
    if (profile.errors.includes('tooShort') || profile.errors.includes('cruiseTooLow')) return null;
    return profile;
  }, [perf, enriched, airports, cruiseAltitudeFt]);
  const samplePoints = useMemo(() => (route ? windSamplePoints(route.points) : []), [route]);
  const winds = useWindsAloft(samplePoints, useWinds && route !== null);
  const samples = useWinds ? winds.data : undefined;

  const fuel = useMemo(() => {
    if (!perf || !route) return null;
    const alternateNm =
      arrival && alternate ? (greatCircleNm(arrival, alternate) as NauticalMiles) : null;
    return planFuel(perf, route, alternateNm, samples ? tailwindFromSamples(samples) : undefined);
  }, [perf, route, arrival, alternate, samples]);

  const wind: PlanWind = !useWinds
    ? 'off'
    : samples
      ? 'forecast'
      : winds.isError
        ? 'failed'
        : 'loading';
  return { fuel, wind };
}
