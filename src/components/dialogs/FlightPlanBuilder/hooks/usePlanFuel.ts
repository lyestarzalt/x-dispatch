import { useMemo } from 'react';
import { profileInputs } from '@/hooks/useRouteProfile';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import { timesAlongRoute } from '@/lib/flightplan/departureTime';
import { type RouteProfile, computeRouteProfile } from '@/lib/flightplan/profile/routeProfile';
import { type FuelPlan, planFuel, profilePerformanceOf } from '@/lib/performance/fuelPlan';
import type { AircraftPerformance } from '@/lib/performance/types';
import {
  type WindSample,
  tailwindFromSamples,
  windSamplePoints,
} from '@/lib/performance/windsAloft';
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
 * The vertical profile the fuel is planned along; null when the plan is too short for the
 * profile or the cruise level is below what it can reach.
 */
export function fuelRouteProfile(
  perf: AircraftPerformance,
  enriched: EnrichedFlightPlan,
  airports: Airport[],
  cruiseAltitudeFt: Feet
): RouteProfile | null {
  const profile = computeRouteProfile(
    profileInputs(enriched, airports),
    cruiseAltitudeFt,
    profilePerformanceOf(perf),
    enriched.stepClimbs
  );
  if (profile.errors.includes('tooShort') || profile.errors.includes('cruiseTooLow')) return null;
  return profile;
}

/** Fuel and time along that profile, to the alternate when there is one, in the given winds. */
export function fuelOnRoute(
  perf: AircraftPerformance,
  route: RouteProfile,
  arrival: PlanEndpoint | null,
  alternate: PlanEndpoint | null,
  samples: WindSample[] | undefined
): FuelPlan {
  const alternateNm =
    arrival && alternate ? (greatCircleNm(arrival, alternate) as NauticalMiles) : null;
  return planFuel(perf, route, alternateNm, samples ? tailwindFromSamples(samples) : undefined);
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
    return fuelRouteProfile(perf, enriched, airports, cruiseAltitudeFt);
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
    return fuelOnRoute(perf, route, arrival, alternate, samples);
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
