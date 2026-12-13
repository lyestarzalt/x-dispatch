import { useMemo } from 'react';
import { profileInputs } from '@/hooks/useRouteProfile';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import { timesAlongRoute } from '@/lib/flightplan/departureTime';
import { computeRouteProfile } from '@/lib/flightplan/profile/routeProfile';
import { type FuelPlan, planFuel, profilePerformanceOf } from '@/lib/performance/fuelPlan';
import type { AircraftPerformance } from '@/lib/performance/types';
import { tailwindFromSamples, windSamplePoints } from '@/lib/performance/windsAloft';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { useWindsAloft } from '@/queries/useWindsAloft';
import type { EnrichedFlightPlan } from '@/types/fms';
import type { Feet, Milliseconds, NauticalMiles } from '@/types/units';

/** Where the plan's winds come from: still air, the forecast, or still air while it fails. */
export type PlanWind = 'off' | 'loading' | 'forecast' | 'failed';

export interface PlanFuelResult {
  fuel: FuelPlan | null;
  wind: PlanWind;
}

/**
 * Time and fuel of the resolved plan for the aircraft's profile, flown along the same
 * vertical profile the strip draws (restrictions included), with the forecast winds aloft
 * when `useWinds` is on, each stretch at the hour it is flown after a takeoff at `takeoffMs`;
 * fuel is null without a profile, a resolved plan or a cruise level.
 */
export function usePlanFuel(
  perf: AircraftPerformance | undefined,
  enriched: EnrichedFlightPlan | undefined,
  airports: Airport[],
  cruiseAltitudeFt: Feet | null,
  arrival: PlanEndpoint | null,
  alternate: PlanEndpoint | null,
  useWinds: boolean,
  takeoffMs: Milliseconds
): PlanFuelResult {
  const route = useMemo(() => {
    if (!perf || !enriched || !cruiseAltitudeFt) return null;
    const profile = computeRouteProfile(
      profileInputs(enriched, airports),
      cruiseAltitudeFt,
      profilePerformanceOf(perf),
      enriched.stepClimbs
    );
    if (profile.errors.includes('tooShort') || profile.errors.includes('cruiseTooLow')) return null;
    return profile;
  }, [perf, enriched, airports, cruiseAltitudeFt]);
  const samplePoints = useMemo(() => (route ? windSamplePoints(route.points) : []), [route]);
  // When each sample point is reached, from the still-air time: near enough to pick the hour.
  const stillAirMinutes = useMemo(
    () => (perf && route ? planFuel(perf, route).tripMinutes : 0),
    [perf, route]
  );
  const sampleTimes = useMemo(
    () => timesAlongRoute(takeoffMs, stillAirMinutes, samplePoints.length),
    [takeoffMs, stillAirMinutes, samplePoints.length]
  );
  const winds = useWindsAloft(samplePoints, useWinds && route !== null, sampleTimes);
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
