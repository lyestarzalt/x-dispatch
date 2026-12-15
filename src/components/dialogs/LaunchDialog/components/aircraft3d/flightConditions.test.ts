import { describe, expect, it } from 'vitest';
import { createDefaultWeatherConfig } from '@/components/dialogs/LaunchDialog/weatherTypes';
import { cloudCover, flightInstant, isWetWeather } from './flightConditions';
import { FEW_CLOUDS } from './skyLook';

describe('flightInstant', () => {
  const now = Date.UTC(2026, 11, 14, 12, 0);

  it('is now when the flight uses the real time', () => {
    expect(flightInstant(6, true, now, 14)).toBe(now);
  });

  it('is today at the hour set, counted from the local hour it is now', () => {
    // 14:00 local now, flight at 06:30 local: eight and a half hours earlier.
    expect(flightInstant(6.5, false, now, 14)).toBe(now - 7.5 * 3_600_000);
  });
});

describe('cloudCover', () => {
  const base = createDefaultWeatherConfig();

  it('is a few clouds in live weather, which is not known here', () => {
    expect(cloudCover({ ...base, mode: 'real' })).toBe(FEW_CLOUDS);
  });

  it('is the fullest layer of the preset', () => {
    expect(cloudCover({ ...base, mode: 'preset', preset: 'clear' })).toBe(0);
    expect(cloudCover({ ...base, mode: 'preset', preset: 'stormy' })).toBe(0.95);
  });

  it('is the fullest layer the pilot set', () => {
    const clouds = [
      { type: 'cumulus', cover: 0.3, base_ft: 3000, tops_ft: 6000 },
      { type: 'stratus', cover: 0.7, base_ft: 9000, tops_ft: 11000 },
    ];
    const custom = { ...base.custom, clouds } as typeof base.custom;
    expect(cloudCover({ ...base, mode: 'custom', custom })).toBe(0.7);
  });
});

describe('isWetWeather', () => {
  const base = createDefaultWeatherConfig();

  it('is dry in live weather, which is not known here', () => {
    expect(isWetWeather({ ...base, mode: 'real' })).toBe(false);
  });

  it('follows the preset', () => {
    expect(isWetWeather({ ...base, mode: 'preset', preset: 'clear' })).toBe(false);
    expect(isWetWeather({ ...base, mode: 'preset', preset: 'rainy' })).toBe(true);
    expect(isWetWeather({ ...base, mode: 'preset', preset: 'snowy' })).toBe(false);
  });

  it('follows the ground state of custom weather', () => {
    const custom = { ...base.custom, terrain_state: 'lightly_puddly' as const };
    expect(isWetWeather({ ...base, mode: 'custom', custom })).toBe(true);
  });
});
