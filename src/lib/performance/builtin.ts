/**
 * The built-in profiles, one per ICAO type, computed with OpenAP
 * (`scripts/performance/openap_profiles.py` writes `data/openapProfiles.json`). This table
 * is the only source of figures in the app: a type missing here has no profile until the
 * pilot imports one, and nothing is estimated from a similar type. Usable fuel comes from
 * the aircraft's `.acf` when it states one, since that is the tank the sim holds.
 *
 * The fuel policy (reserve, contingency, taxi, extra) is the pilot's, from the planner
 * settings, so a built-in profile carries none; `idleFuelFlowLbsPerHour` lets the planner
 * turn a taxi time into taxi fuel.
 */
import type { Aircraft } from '@/types/aircraft';
import type { Feet, FeetPerMinute, Knots, Pounds, PoundsPerHour } from '@/types/units';
import data from './data/openapProfiles.json';
import type { AircraftPerformance } from './types';
import type { WeightLimits } from './weights';

interface StageRow {
  speedKt: number;
  fuelFlowLbsPerHour: number;
  verticalSpeedFpm?: number;
}

interface ProfileRow {
  name: string;
  engine: string;
  usableFuelLbs: number;
  cruiseAltitudeFt: number;
  climb: StageRow;
  cruise: StageRow;
  descent: StageRow;
  idleFuelFlowLbsPerHour: number;
  weights: {
    emptyLbs: number | null;
    maxTakeoffLbs: number | null;
    maxLandingLbs: number | null;
    maxZeroFuelLbs: number | null;
  };
}

export interface BuiltinProfile {
  profile: AircraftPerformance;
  /** The altitude the stage figures were computed at. */
  cruiseAltitudeFt: Feet;
  /** All engines at ground idle, for taxi fuel. */
  idleFuelFlowLbsPerHour: PoundsPerHour;
  /** Where the figures come from, shown next to the profile: `OpenAP 2.4`. */
  source: string;
  /** The type's weights from the same source; null where it gives none. */
  limits: WeightLimits;
}

function toProfile(icaoType: string, row: ProfileRow): AircraftPerformance {
  const vertical = (stage: StageRow) => ({
    speedKt: stage.speedKt as Knots,
    fuelFlowLbsPerHour: stage.fuelFlowLbsPerHour as PoundsPerHour,
    verticalSpeedFpm: (stage.verticalSpeedFpm ?? 0) as FeetPerMinute,
  });
  return {
    name: row.name,
    aircraftType: icaoType,
    description: row.engine,
    fuelType: 'jet',
    fuelAsVolume: false,
    usableFuelLbs: row.usableFuelLbs as Pounds,
    reserveFuelLbs: 0 as Pounds,
    taxiFuelLbs: 0 as Pounds,
    extraFuelLbs: 0 as Pounds,
    contingencyPercent: 0,
    minRunwayLengthFt: 0 as Feet,
    runwayType: 'HARD',
    climb: vertical(row.climb),
    cruise: {
      speedKt: row.cruise.speedKt as Knots,
      fuelFlowLbsPerHour: row.cruise.fuelFlowLbsPerHour as PoundsPerHour,
    },
    descent: vertical(row.descent),
    alternate: { speedKt: 0 as Knots, fuelFlowLbsPerHour: 0 as PoundsPerHour },
  };
}

const rows = data.profiles as Record<string, ProfileRow>;

export const BUILTIN_PROFILES: Readonly<Record<string, BuiltinProfile>> = Object.fromEntries(
  Object.entries(rows).map(([icaoType, row]) => [
    icaoType,
    {
      profile: toProfile(icaoType, row),
      cruiseAltitudeFt: row.cruiseAltitudeFt as Feet,
      idleFuelFlowLbsPerHour: row.idleFuelFlowLbsPerHour as PoundsPerHour,
      source: data.source,
      limits: {
        emptyLbs: row.weights.emptyLbs as Pounds | null,
        maxTakeoffLbs: row.weights.maxTakeoffLbs as Pounds | null,
        maxLandingLbs: row.weights.maxLandingLbs as Pounds | null,
        maxZeroFuelLbs: row.weights.maxZeroFuelLbs as Pounds | null,
      },
    },
  ])
);

export function builtinProfile(icaoType: string): BuiltinProfile | undefined {
  return BUILTIN_PROFILES[icaoType.trim().toUpperCase()];
}

/**
 * The profile for an aircraft from the table, with the usable fuel of its `.acf` when the
 * file states one; undefined when its type has no profile.
 */
export function profileForAircraft(
  aircraft: Pick<Aircraft, 'icao' | 'maxFuel'>
): AircraftPerformance | undefined {
  const entry = builtinProfile(aircraft.icao);
  if (!entry) return undefined;
  if (!(aircraft.maxFuel > 0)) return entry.profile;
  return { ...entry.profile, usableFuelLbs: aircraft.maxFuel };
}
