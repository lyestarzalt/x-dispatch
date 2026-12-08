import { describe, expect, it } from 'vitest';
import { builtinProfile } from './builtin';
import { type FormUnits, formFromProfile, profileFromForm } from './profileForm';

const IMPERIAL: FormUnits = { weight: 'lbs', speed: 'kts', verticalSpeed: 'fpm' };
const METRIC: FormUnits = { weight: 'kg', speed: 'kmh', verticalSpeed: 'ms' };
const SEED = {
  aircraftType: 'C172',
  name: 'Cessna Skyhawk',
  usableFuelLbs: 318,
  fuelType: 'avgas' as const,
};

describe('profile form', () => {
  it('starts a new profile from the aircraft, figures empty', () => {
    const form = formFromProfile(null, SEED, IMPERIAL);
    expect(form).toMatchObject({
      aircraftType: 'C172',
      name: 'Cessna Skyhawk',
      fuelType: 'avgas',
      usableFuel: '318',
    });
    expect(form.climb).toEqual({ speed: '', verticalSpeed: '', fuelFlow: '' });
    expect(profileFromForm(form, IMPERIAL, null)).toEqual({ ok: false, error: 'figures' });
  });

  it('reads a filled form into a profile', () => {
    const form = formFromProfile(null, SEED, IMPERIAL);
    form.climb = { speed: '79', verticalSpeed: '700', fuelFlow: '60' };
    form.cruise = { speed: '122', verticalSpeed: '', fuelFlow: '52,5' };
    form.descent = { speed: '130', verticalSpeed: '500', fuelFlow: '30' };
    form.taxiFuel = '7';
    const result = profileFromForm(form, IMPERIAL, null);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile).toMatchObject({
      aircraftType: 'C172',
      fuelType: 'avgas',
      usableFuelLbs: 318,
      taxiFuelLbs: 7,
      climb: { speedKt: 79, verticalSpeedFpm: 700, fuelFlowLbsPerHour: 60 },
      cruise: { speedKt: 122, fuelFlowLbsPerHour: 52.5 },
      descent: { speedKt: 130, verticalSpeedFpm: 500, fuelFlowLbsPerHour: 30 },
    });
  });

  it('round-trips a profile through metric fields to within a rounding', () => {
    const b738 = builtinProfile('B738')!.profile;
    const result = profileFromForm(formFromProfile(b738, SEED, METRIC), METRIC, b738);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile.cruise.speedKt).toBeCloseTo(b738.cruise.speedKt, 0);
    expect(
      Math.abs(result.profile.climb.verticalSpeedFpm - b738.climb.verticalSpeedFpm)
    ).toBeLessThan(100);
    expect(
      Math.abs(result.profile.cruise.fuelFlowLbsPerHour - b738.cruise.fuelFlowLbsPerHour)
    ).toBeLessThan(2);
    expect(result.profile.alternate).toEqual(b738.alternate);
  });

  it('refuses a type that is not an ICAO designator', () => {
    const form = formFromProfile(builtinProfile('A320')!.profile, SEED, IMPERIAL);
    expect(profileFromForm({ ...form, aircraftType: 'Cessna' }, IMPERIAL, null)).toEqual({
      ok: false,
      error: 'type',
    });
    expect(profileFromForm({ ...form, aircraftType: ' a20n ' }, IMPERIAL, null)).toMatchObject({
      ok: true,
      profile: { aircraftType: 'A20N' },
    });
  });
});
