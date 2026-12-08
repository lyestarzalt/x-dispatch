/**
 * The profile editor's fields: every figure as the text the pilot types, in their display
 * units, and back to a profile in the canonical units.
 */
import type { WeightUnit } from '@/lib/utils/format';
import {
  convertSpeed,
  convertVerticalSpeed,
  convertWeight,
  parseSpeedInput,
  parseVerticalSpeedInput,
  parseWeightInput,
} from '@/lib/utils/units';
import type { SpeedUnit, VerticalSpeedUnit } from '@/lib/utils/units/types';
import type { FeetPerMinute, Knots, Pounds, PoundsPerHour } from '@/types/units';
import type { AircraftPerformance, FuelType } from './types';

export interface FormUnits {
  weight: WeightUnit;
  speed: SpeedUnit;
  verticalSpeed: VerticalSpeedUnit;
}

/** The figures of one stage; cruise has no vertical speed. */
export interface StageFields {
  speed: string;
  verticalSpeed: string;
  fuelFlow: string;
}

export interface ProfileForm {
  aircraftType: string;
  name: string;
  fuelType: FuelType;
  usableFuel: string;
  taxiFuel: string;
  climb: StageFields;
  cruise: StageFields;
  descent: StageFields;
}

export type ProfileFormError = 'type' | 'figures';

export const STAGE_KEYS = ['climb', 'cruise', 'descent'] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

/** What a new profile starts from when there is nothing to copy. */
export interface ProfileSeed {
  aircraftType: string;
  name: string;
  usableFuelLbs: Pounds | null;
  fuelType: FuelType;
}

const ICAO_TYPE = /^[A-Z0-9]{2,4}$/;

function text(value: number): string {
  return value > 0 ? String(Math.round(value)) : '';
}

export function formFromProfile(
  profile: AircraftPerformance | null,
  seed: ProfileSeed,
  units: FormUnits
): ProfileForm {
  const weight = (lbs: number) => text(convertWeight(lbs as Pounds, units.weight));
  const speed = (kt: number) => text(convertSpeed(kt as Knots, units.speed));
  const rate = (fpm: number) =>
    text(convertVerticalSpeed(fpm as FeetPerMinute, units.verticalSpeed));
  if (!profile) {
    const blank = { speed: '', verticalSpeed: '', fuelFlow: '' };
    return {
      aircraftType: seed.aircraftType,
      name: seed.name,
      fuelType: seed.fuelType,
      usableFuel: seed.usableFuelLbs ? weight(seed.usableFuelLbs) : '',
      taxiFuel: '',
      climb: blank,
      cruise: blank,
      descent: blank,
    };
  }
  return {
    aircraftType: profile.aircraftType,
    name: profile.name,
    fuelType: profile.fuelType,
    usableFuel: weight(profile.usableFuelLbs),
    taxiFuel: weight(profile.taxiFuelLbs),
    climb: {
      speed: speed(profile.climb.speedKt),
      verticalSpeed: rate(profile.climb.verticalSpeedFpm),
      fuelFlow: weight(profile.climb.fuelFlowLbsPerHour),
    },
    cruise: {
      speed: speed(profile.cruise.speedKt),
      verticalSpeed: '',
      fuelFlow: weight(profile.cruise.fuelFlowLbsPerHour),
    },
    descent: {
      speed: speed(profile.descent.speedKt),
      verticalSpeed: rate(profile.descent.verticalSpeedFpm),
      fuelFlow: weight(profile.descent.fuelFlowLbsPerHour),
    },
  };
}

/** A typed number; null for an empty, malformed or negative field. */
function number(value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * The profile the fields describe, on top of `base` (which keeps what the editor does not
 * show: alternate figures, runway, the file's units). Every speed, rate and flow must be
 * above zero; usable and taxi fuel may be left empty.
 */
export function profileFromForm(
  form: ProfileForm,
  units: FormUnits,
  base: AircraftPerformance | null
): { ok: true; profile: AircraftPerformance } | { ok: false; error: ProfileFormError } {
  const aircraftType = form.aircraftType.trim().toUpperCase();
  if (!ICAO_TYPE.test(aircraftType)) return { ok: false, error: 'type' };
  const positive = (value: string) => {
    const n = number(value);
    return n !== null && n > 0 ? n : null;
  };
  const figures = {
    climbSpeed: positive(form.climb.speed),
    climbRate: positive(form.climb.verticalSpeed),
    climbFlow: positive(form.climb.fuelFlow),
    cruiseSpeed: positive(form.cruise.speed),
    cruiseFlow: positive(form.cruise.fuelFlow),
    descentSpeed: positive(form.descent.speed),
    descentRate: positive(form.descent.verticalSpeed),
    descentFlow: positive(form.descent.fuelFlow),
  };
  if (Object.values(figures).some((v) => v === null)) return { ok: false, error: 'figures' };
  const f = figures as Record<keyof typeof figures, number>;
  const lbs = (value: number) => parseWeightInput(value, units.weight);
  const flow = (value: number) => lbs(value) as number as PoundsPerHour;
  const kt = (value: number) => parseSpeedInput(value, units.speed);
  const fpm = (value: number) => parseVerticalSpeedInput(value, units.verticalSpeed);
  return {
    ok: true,
    profile: {
      name: form.name.trim() || aircraftType,
      aircraftType,
      description: base?.description ?? '',
      fuelType: form.fuelType,
      fuelAsVolume: base?.fuelAsVolume ?? false,
      usableFuelLbs: lbs(number(form.usableFuel) ?? 0),
      taxiFuelLbs: lbs(number(form.taxiFuel) ?? 0),
      reserveFuelLbs: base?.reserveFuelLbs ?? (0 as Pounds),
      extraFuelLbs: base?.extraFuelLbs ?? (0 as Pounds),
      contingencyPercent: base?.contingencyPercent ?? 0,
      minRunwayLengthFt: base?.minRunwayLengthFt ?? 0,
      runwayType: base?.runwayType ?? 'HARD',
      climb: {
        speedKt: kt(f.climbSpeed),
        verticalSpeedFpm: fpm(f.climbRate),
        fuelFlowLbsPerHour: flow(f.climbFlow),
      },
      cruise: { speedKt: kt(f.cruiseSpeed), fuelFlowLbsPerHour: flow(f.cruiseFlow) },
      descent: {
        speedKt: kt(f.descentSpeed),
        verticalSpeedFpm: fpm(f.descentRate),
        fuelFlowLbsPerHour: flow(f.descentFlow),
      },
      alternate: base?.alternate ?? { speedKt: 0 as Knots, fuelFlowLbsPerHour: 0 as PoundsPerHour },
    },
  };
}
