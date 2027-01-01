/**
 * A search over the current METAR of every reporting airport, and destinations picked by
 * distance, weather and online ATC: the planner's Explore lists, as an assistant reads them.
 */
import { findAirport } from '@/lib/airports/xplaneCode';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import { type RandomRoute } from '@/lib/flightplan/builder/randomRoute';
import type { MetarObservation, WeatherCategory } from '@/lib/weatherScan/parseMetarFeed';
import type { Airport } from '@/lib/xplaneServices/dataService';

export const WEATHER_CONDITIONS = [
  'snow',
  'freezing',
  'fog',
  'lowVisibility',
  'lowCeiling',
  'heavyPrecipitation',
  'thunderstorm',
  'severe',
  'dustSand',
  'strongWind',
  'clear',
] as const satisfies readonly WeatherCategory[];

export interface WeatherFilter {
  /** Reports showing any of these. */
  conditions?: readonly WeatherCategory[];
  near?: string;
  within_nm?: number;
  /** Two-letter start of the airport code: "EG" United Kingdom, "K" the contiguous US. */
  region?: string;
  max_visibility_m?: number;
  max_ceiling_ft?: number;
  min_gust_kt?: number;
  limit?: number;
}

/** Reports one search answer lists unless the assistant asks for more. */
export const WEATHER_LIST_DEFAULT = 20;
const NEAR_DEFAULT_NM = 200;

/** What a search says when `near` names no airport. */
export function unknownAirport(code: string): string {
  return `No airport ${code.trim().toUpperCase()} is known.`;
}

/** Reports matching every condition given: nearest first with `near`, else worst visibility first. */
export function searchWeather(
  observations: MetarObservation[],
  airports: Airport[],
  filter: WeatherFilter
) {
  const centre = filter.near ? findAirport(airports, filter.near.toUpperCase()) : undefined;
  if (filter.near && !centre) {
    return { error: unknownAirport(filter.near), reports_checked: 0, matching: 0, airports: [] };
  }
  const withinNm = filter.within_nm ?? NEAR_DEFAULT_NM;
  const region = filter.region?.trim().toUpperCase() ?? '';
  const byCode = new Map(airports.map((airport) => [airport.icao.toUpperCase(), airport]));

  const matches: {
    report: MetarObservation;
    airport: Airport | undefined;
    distanceNm: number | null;
  }[] = [];
  for (const report of observations) {
    if (region && !report.icao.startsWith(region)) continue;
    if (
      filter.conditions?.length &&
      !filter.conditions.some((c) => report.categories.includes(c))
    ) {
      continue;
    }
    if (filter.max_visibility_m !== undefined) {
      if (report.visibilityMetres === null || report.visibilityMetres > filter.max_visibility_m)
        continue;
    }
    if (filter.max_ceiling_ft !== undefined) {
      if (report.ceilingFeet === null || report.ceilingFeet > filter.max_ceiling_ft) continue;
    }
    if (filter.min_gust_kt !== undefined) {
      if (report.gustKt === null || report.gustKt < filter.min_gust_kt) continue;
    }
    const airport = byCode.get(report.icao);
    let distanceNm: number | null = null;
    if (centre) {
      // Without a known position the station cannot be placed around the airport.
      if (!airport) continue;
      distanceNm = greatCircleNm(
        { latitude: centre.lat, longitude: centre.lon },
        { latitude: airport.lat, longitude: airport.lon }
      );
      if (distanceNm > withinNm) continue;
    }
    matches.push({ report, airport, distanceNm });
  }
  matches.sort((a, b) =>
    centre
      ? (a.distanceNm ?? 0) - (b.distanceNm ?? 0)
      : (a.report.visibilityMetres ?? Infinity) - (b.report.visibilityMetres ?? Infinity)
  );

  const shown = matches.slice(0, filter.limit ?? WEATHER_LIST_DEFAULT);
  return {
    error: undefined,
    reports_checked: observations.length,
    matching: matches.length,
    ...(shown.length < matches.length && { not_shown: matches.length - shown.length }),
    airports: shown.map(({ report, airport, distanceNm }) => ({
      icao: report.icao,
      name: airport?.name ?? null,
      conditions: report.categories,
      visibility_m: report.visibilityMetres,
      ceiling_ft: report.ceilingFeet,
      gust_kt: report.gustKt,
      age_minutes: Math.round(report.ageMinutes),
      metar: report.raw,
      ...(distanceNm !== null && { distance_nm: Math.round(distanceNm) }),
    })),
  };
}

/** Each report's conditions by airport code, the shape the destination finder reads. */
export function conditionsByAirport(
  observations: MetarObservation[]
): Map<string, WeatherCategory[]> {
  return new Map(observations.map((report) => [report.icao, report.categories]));
}

export function destinationsAnswer(origin: Airport, routes: RandomRoute[]) {
  return {
    from: origin.icao,
    destinations: routes.map((route) => ({
      icao: route.airport.icao,
      name: route.airport.name,
      country: route.airport.country,
      distance_nm: Math.round(route.distanceNm),
      about_minutes: Math.round(route.minutes),
      conditions: route.weather,
      atc_online: route.staffed,
      custom_scenery: route.airport.isCustom,
    })),
  };
}
