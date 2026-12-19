import { isRecord } from '@/lib/utils/typeGuards';
import { FEET_PER_METER } from '@/lib/utils/units/constants';
import { isValidICAO } from '@/lib/utils/validation';
import type { Feet, Knots } from '@/types/units';
import type { OfpHttpResult } from './ofp';

/**
 * SimBrief's takeoff and landing calculators (`GET /v2/performance/takeoff|landing`): what is
 * asked, checked in main before it is sent, and the answer read into a summary. Weather left out
 * of the request is taken by SimBrief from the latest METAR.
 */
const BASE = 'https://api.simbrief.com/v2/performance';

export type PerformanceKind = 'takeoff' | 'landing';

const SETTING = /^[A-Za-z0-9 +./-]{1,16}$/;

/** Optional inputs by SimBrief's parameter name, with what main accepts for each. */
export const PERFORMANCE_OPTION_PATTERNS = {
  flap_setting: SETTING,
  thrust_setting: SETTING,
  brake_setting: SETTING,
  enable_flex: /^[01]$/,
  enable_bleeds: /^[01]$/,
  enable_anti_ice: /^(auto|[012])$/,
  reverser_credit: /^[01]$/,
  surface_condition: /^(dry|wet)$/,
  /** `270/15` (direction and knots) or a head/tailwind component (`-5`). */
  wind: /^(\d{3}\/\d{1,3}|-?\d{1,2})$/,
  /** Degrees Celsius. */
  temperature: /^-?\d{1,2}$/,
} as const;

export type PerformanceOption = keyof typeof PERFORMANCE_OPTION_PATTERNS;

export interface PerformanceRequest {
  kind: PerformanceKind;
  airport: string;
  /** Runway ident without a prefix (`22R`). */
  runway: string;
  /** A SimBrief type code or an airframe's internal ID. */
  aircraft: string;
  /** Takeoff or landing weight, in `units`. */
  weight: number;
  units: 'kgs' | 'lbs';
  options: Partial<Record<PerformanceOption, string>>;
}

/** The request as main accepts it from the window, or null when any part is malformed. */
export function validatePerformanceRequest(raw: unknown): PerformanceRequest | null {
  if (!isRecord(raw)) return null;
  const { kind, airport, runway, aircraft, weight, units } = raw;
  if (kind !== 'takeoff' && kind !== 'landing') return null;
  if (typeof airport !== 'string' || !isValidICAO(airport)) return null;
  if (typeof runway !== 'string' || !/^\d{2}[LCR]?$/.test(runway)) return null;
  if (typeof aircraft !== 'string' || !/^[A-Za-z0-9_-]{2,24}$/.test(aircraft)) return null;
  if (
    typeof weight !== 'number' ||
    !Number.isInteger(weight) ||
    weight <= 0 ||
    weight > 2_000_000
  ) {
    return null;
  }
  if (units !== 'kgs' && units !== 'lbs') return null;
  const options: PerformanceRequest['options'] = {};
  if (raw.options !== undefined) {
    if (!isRecord(raw.options)) return null;
    for (const [key, value] of Object.entries(raw.options)) {
      const pattern = (PERFORMANCE_OPTION_PATTERNS as Record<string, RegExp | undefined>)[key];
      if (!pattern || typeof value !== 'string' || !pattern.test(value)) return null;
      options[key as PerformanceOption] = value;
    }
  }
  return { kind, airport, runway, aircraft, weight, units, options };
}

export function performanceUrl(request: PerformanceRequest): string {
  const query = new URLSearchParams({
    airport: request.airport,
    runway: request.runway,
    aircraft: request.aircraft,
    weight: String(request.weight),
    weight_units: request.units,
    ...request.options,
  });
  return `${BASE}/${request.kind}?${query.toString()}`;
}

export type PerformanceResult =
  | { success: true; data: Record<string, unknown> }
  | { success: false; code: 'not_signed_in' | 'failed'; error: string };

/** SimBrief's reason in an error body, wherever it put it. */
function reasonIn(raw: unknown): string {
  if (!isRecord(raw)) return '';
  const nested = isRecord(raw.error) ? raw.error.message : raw.error;
  for (const value of [nested, raw.message, raw.detail, raw.status]) {
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 300);
  }
  return '';
}

export function parsePerformanceResponse(result: OfpHttpResult): PerformanceResult {
  if (result.statusCode === 401) {
    return { success: false, code: 'not_signed_in', error: 'SimBrief refused the sign-in' };
  }
  let raw: unknown = null;
  try {
    raw = JSON.parse(result.data ?? '');
  } catch {
    // Not JSON: the HTTP status is all there is.
  }
  const ok = result.statusCode !== undefined && result.statusCode >= 200 && result.statusCode < 300;
  if (
    !ok ||
    !isRecord(raw) ||
    (raw.error !== undefined && raw.error !== null && raw.error !== '')
  ) {
    return {
      success: false,
      code: 'failed',
      error: reasonIn(raw) || result.error || `HTTP ${result.statusCode ?? 'error'}`,
    };
  }
  return { success: true, data: raw };
}

/** A V-speed by the name it is called on the flight deck (`V1`, `GREEN DOT`). */
export interface PerformanceSpeed {
  label: string;
  kt: Knots;
}

/** A distance the calculation needs, drawn against the runway that is there. */
export interface PerformanceDistance {
  name: 'acceleratestop' | 'accelerate_go' | 'actual' | 'factored';
  ft: Feet;
}

/** A setting SimBrief chose or was given (`flaps: 1`, `brakes: AUTO LOW`). */
export interface PerformanceSetting {
  name: 'flaps' | 'thrust' | 'bleeds' | 'anti_ice' | 'brakes' | 'reversers';
  value: string;
}

/**
 * A takeoff or landing calculation as the result card shows it. Every figure is SimBrief's
 * own; one it did not give is left out, never worked out here.
 */
export interface PerformanceSummary {
  kind: PerformanceKind;
  speeds: PerformanceSpeed[];
  settings: PerformanceSetting[];
  /** Assumed (flex) temperature of a reduced-thrust takeoff, degrees Celsius. */
  flexTemperatureC: number | null;
  runwayIdent: string;
  /** Runway there is to use: TORA for a takeoff, LDA for a landing. */
  availableFt: Feet | null;
  distances: PerformanceDistance[];
  /** False when SimBrief says the runway is too short. */
  sufficientRunway: boolean;
  headwindKt: Knots | null;
  crosswindKt: Knots | null;
  /** The heaviest this runway and weather allow, in `weightUnits`, and what sets it. */
  maxWeight: number | null;
  limit: string;
  weightUnits: 'kgs' | 'lbs';
  /** The weather it was worked out with: wind as `250/17`, temperature, altimeter, surface. */
  wind: string;
  temperatureC: number | null;
  altimeter: string;
  surface: string;
  /** SimBrief's own text report of the calculation. */
  report: string;
}

const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const str = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/**
 * Reads a calculator answer (shape seen 2026-12-19: `inputs`, `runway`, `result`, `message`).
 * Null when it carries no result. Lengths are feet unless the answer says metres.
 */
export function readPerformance(
  kind: PerformanceKind,
  data: Record<string, unknown>
): PerformanceSummary | null {
  if (!isRecord(data.result)) return null;
  const { result } = data;
  const inputs = record(data.inputs);
  const runway = record(data.runway);
  const metres = str(inputs.length_units).toLowerCase() === 'm';
  const feet = (value: unknown): Feet | null => {
    const n = num(value);
    return n === null || n <= 0 ? null : metres ? n * FEET_PER_METER : n;
  };

  const speeds: PerformanceSpeed[] = [];
  const speed = (label: string, value: unknown) => {
    const kt = num(value);
    if (label && kt !== null && kt > 0) speeds.push({ label, kt });
  };
  const settings: PerformanceSetting[] = [];
  const setting = (name: PerformanceSetting['name'], value: unknown) => {
    if (str(value)) settings.push({ name, value: str(value) });
  };
  const distances: PerformanceDistance[] = [];
  const distance = (name: PerformanceDistance['name'], value: unknown) => {
    const ft = feet(value);
    if (ft !== null) distances.push({ name, ft });
  };

  if (kind === 'takeoff') {
    speed('V1', result.speeds_v1);
    speed('VR', result.speeds_vr);
    speed('V2', result.speeds_v2);
    speed(str(result.speeds_other_id), result.speeds_other);
    setting('flaps', result.flap_setting);
    setting('thrust', result.thrust_setting);
    setting('bleeds', result.bleed_setting);
    setting('anti_ice', result.anti_ice_setting);
    distance('acceleratestop', result.distance_reject);
    distance('accelerate_go', result.distance_continue);
  } else {
    speed('VREF', result.speeds_vref);
    speed('VAPP', result.speeds_vapp);
    setting('flaps', result.flap_setting);
    setting('brakes', result.brake_setting);
    setting('reversers', result.reverser_credit);
    distance('actual', result.actual_distance);
    distance('factored', result.factored_distance);
  }

  const windSpeed = num(inputs.wind_speed);
  const windDirection = num(inputs.wind_direction);
  const flex = str(result.thrust_setting).toUpperCase() === 'FLEX';
  return {
    kind,
    speeds,
    settings,
    flexTemperatureC: flex ? num(result.flex_temperature) : null,
    runwayIdent: str(runway.identifier),
    availableFt: feet(kind === 'takeoff' ? runway.length_tora : runway.length_lda),
    distances,
    sufficientRunway: result.sufficient_runway !== false,
    headwindKt: num(runway.headwind_component),
    crosswindKt: num(runway.crosswind_component),
    maxWeight: num(result.max_weight),
    limit: str(result.limit_code_long),
    weightUnits: str(inputs.weight_units).toLowerCase() === 'kgs' ? 'kgs' : 'lbs',
    wind:
      windSpeed !== null && windDirection !== null
        ? `${String(Math.round(windDirection)).padStart(3, '0')}/${Math.round(windSpeed)}`
        : '',
    temperatureC: num(inputs.temperature),
    altimeter: str(inputs.altimeter),
    surface: str(inputs.surface_condition),
    report: str(data.message),
  };
}
