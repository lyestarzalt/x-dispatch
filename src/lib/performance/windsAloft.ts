/**
 * Upper winds along a route from Open-Meteo's forecast on pressure levels: the request, the
 * reply, and the tailwind component on a leg at its altitude. Speeds are knots.
 */
import { type LatLon, bearingDeg, greatCircleNm } from '@/lib/flightplan/builder/geometry';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { signedAngleDelta } from '@/lib/utils/math';
import type { Feet, Knots, NauticalMiles, TrueDegrees } from '@/types/units';
import type { TailwindAt } from './fuelPlan';

/** Pressure levels asked for, hPa, low to high altitude. */
export const WIND_LEVELS_HPA = [850, 700, 500, 400, 300, 250, 200, 150] as const;

/** Standard-atmosphere pressure altitude of a level. */
export function pressureAltitudeFt(hPa: number): Feet {
  // ISA troposphere: h = 145366.45 × (1 − (p / 1013.25)^0.190284).
  return (145366.45 * (1 - (hPa / 1013.25) ** 0.190284)) as Feet;
}

const LEVEL_ALTITUDES_FT = WIND_LEVELS_HPA.map(pressureAltitudeFt);

/** Most points sent in one request. */
export const MAX_WIND_POINTS = 20;

const DEFAULT_SPACING_NM = 100 as NauticalMiles;

/** The wind at one place, per level: components towards east (u) and north (v), knots. */
export interface WindSample extends LatLon {
  u: (number | null)[];
  v: (number | null)[];
}

export interface RoutePoint extends LatLon {
  distanceNm: NauticalMiles;
}

/** Points along the route about `spacingNm` apart, ends included, at most `MAX_WIND_POINTS`. */
export function windSamplePoints(
  points: RoutePoint[],
  spacingNm: NauticalMiles = DEFAULT_SPACING_NM
): LatLon[] {
  if (points.length === 0) return [];
  const total = points[points.length - 1]!.distanceNm;
  const count = Math.min(MAX_WIND_POINTS, Math.max(2, Math.ceil(total / spacingNm) + 1));
  const out: LatLon[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const d = count === 1 ? 0 : (total * k) / (count - 1);
    while (j < points.length - 2 && points[j + 1]!.distanceNm < d) j++;
    const a = points[j]!;
    const b = points[Math.min(j + 1, points.length - 1)]!;
    const span = b.distanceNm - a.distanceNm;
    const f = span > 0 ? Math.min(1, Math.max(0, (d - a.distanceNm) / span)) : 0;
    const lon = a.longitude + signedAngleDelta(a.longitude, b.longitude) * f;
    out.push({
      latitude: round2(a.latitude + (b.latitude - a.latitude) * f),
      longitude: round2(((((lon + 180) % 360) + 360) % 360) - 180),
    });
  }
  return out;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** The Open-Meteo request for the points' winds on every level, in knots, hours in UTC. */
export function windsAloftUrl(points: LatLon[]): string {
  const hourly = WIND_LEVELS_HPA.flatMap((p) => [
    `wind_speed_${p}hPa`,
    `wind_direction_${p}hPa`,
  ]).join(',');
  const params = new URLSearchParams({
    latitude: points.map((p) => round2(p.latitude)).join(','),
    longitude: points.map((p) => round2(p.longitude)).join(','),
    hourly,
    wind_speed_unit: 'kn',
    timezone: 'GMT',
    // Today and the two days after: a takeoff planned for tomorrow and a long flight from it.
    forecast_days: '3',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

interface OpenMeteoLocation {
  latitude?: unknown;
  longitude?: unknown;
  hourly?: Record<string, unknown>;
}

function numberAt(series: unknown, index: number): number | null {
  if (!Array.isArray(series)) return null;
  const value: unknown = series[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A forecast hour further than this from the time asked for is not a forecast for it. */
const MAX_HOUR_GAP_MS = 3 * 3_600_000;

/**
 * The forecast hour nearest `at` for each point; with one time per point, each point at its
 * own. Null when the reply is not a forecast or does not reach the time asked for.
 */
export function parseWindsAloft(body: string, at: Date | readonly Date[]): WindSample[] | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const locations = (Array.isArray(json) ? json : [json]) as OpenMeteoLocation[];
  const samples: WindSample[] = [];
  for (const [index, loc] of locations.entries()) {
    const when = at instanceof Date ? at : (at[index] ?? at[at.length - 1]);
    if (!when) return null;
    const times = loc?.hourly?.time;
    if (
      typeof loc?.latitude !== 'number' ||
      typeof loc.longitude !== 'number' ||
      !Array.isArray(times)
    ) {
      return null;
    }
    let hour = -1;
    let best = Infinity;
    times.forEach((t, i) => {
      const gap = Math.abs(Date.parse(`${String(t)}Z`) - when.getTime());
      if (gap < best) {
        best = gap;
        hour = i;
      }
    });
    if (hour < 0 || best > MAX_HOUR_GAP_MS) return null;
    const u: (number | null)[] = [];
    const v: (number | null)[] = [];
    for (const p of WIND_LEVELS_HPA) {
      const speed = numberAt(loc.hourly![`wind_speed_${p}hPa`], hour);
      const from = numberAt(loc.hourly![`wind_direction_${p}hPa`], hour);
      if (speed === null || from === null) {
        u.push(null);
        v.push(null);
        continue;
      }
      // The direction is where the wind comes from, so it blows towards the opposite way.
      u.push(-speed * Math.sin(toRadians(from)));
      v.push(-speed * Math.cos(toRadians(from)));
    }
    samples.push({ latitude: loc.latitude, longitude: loc.longitude, u, v });
  }
  return samples;
}

/** The wind at the nearest sample, between the levels around the altitude; null when none. */
export function windAt(
  samples: WindSample[],
  point: LatLon,
  altitudeFt: Feet
): { u: number; v: number } | null {
  let nearest: WindSample | null = null;
  let best = Infinity;
  for (const s of samples) {
    const d = greatCircleNm(s, point);
    if (d < best) {
      best = d;
      nearest = s;
    }
  }
  if (!nearest) return null;
  const levels = LEVEL_ALTITUDES_FT.map((alt, i) => ({
    alt,
    u: nearest.u[i] ?? null,
    v: nearest.v[i] ?? null,
  })).filter((l): l is { alt: Feet; u: number; v: number } => l.u !== null && l.v !== null);
  if (levels.length === 0) return null;
  if (altitudeFt <= levels[0]!.alt) return { u: levels[0]!.u, v: levels[0]!.v };
  const top = levels[levels.length - 1]!;
  if (altitudeFt >= top.alt) return { u: top.u, v: top.v };
  const i = levels.findIndex((l) => l.alt >= altitudeFt);
  const lo = levels[i - 1]!;
  const hi = levels[i]!;
  const f = (altitudeFt - lo.alt) / (hi.alt - lo.alt);
  return { u: lo.u + (hi.u - lo.u) * f, v: lo.v + (hi.v - lo.v) * f };
}

/** The wind's component along a true track; positive is a tailwind. */
export function tailwindComponent(wind: { u: number; v: number }, track: TrueDegrees): Knots {
  const t = toRadians(track);
  return (wind.u * Math.sin(t) + wind.v * Math.cos(t)) as Knots;
}

/** The tailwind on each leg: the wind at its midpoint and altitude along its track. */
export function tailwindFromSamples(samples: WindSample[]): TailwindAt {
  return (from, to, altitudeFt) => {
    const mid: LatLon = {
      latitude: (from.latitude + to.latitude) / 2,
      longitude: from.longitude + signedAngleDelta(from.longitude, to.longitude) / 2,
    };
    const wind = windAt(samples, mid, altitudeFt);
    return wind ? tailwindComponent(wind, bearingDeg(from, to)) : (0 as Knots);
  };
}
