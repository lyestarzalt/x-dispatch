import type { WeatherConfig } from '@/components/dialogs/LaunchDialog/weatherTypes';
import { getPresetDefaults } from '@/components/dialogs/LaunchDialog/weatherTypes';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { KNOTS_PER_MPS } from '@/lib/utils/units/constants';
import type { Degrees, Meters, Milliseconds } from '@/types/units';
import { type OutsideAir, STILL_AIR } from './outdoors';
import { CLEAR_VISIBILITY, FEW_CLOUDS } from './skyLook';

const HOUR_MS: Milliseconds = 3_600_000;

/**
 * The moment the flight starts at: now, or today at the local hour the pilot set.
 *
 * @param localHourNow the hour it is now where the flight starts, 0 to 24
 */
export function flightInstant(
  timeOfDay: number,
  useRealWorldTime: boolean,
  nowMs: Milliseconds,
  localHourNow: number
): Milliseconds {
  return useRealWorldTime ? nowMs : nowMs + (timeOfDay - localHourNow) * HOUR_MS;
}

/**
 * How much of the sky is cloud in the weather the pilot chose, 0 clear to 1 overcast: the
 * fullest of its layers. Live weather is not known here, so it counts as a few clouds.
 */
export function cloudCover(weather: WeatherConfig): number {
  if (weather.mode === 'real') return FEW_CLOUDS;
  const state = weather.mode === 'preset' ? getPresetDefaults(weather.preset) : weather.custom;
  return state.clouds.reduce((most, layer) => Math.max(most, layer.cover), 0);
}

/** Metres in a kilometre, the unit the weather's visibility is set in. */
const M_PER_KM = 1000;

/**
 * How far one sees in the weather the pilot chose. Live weather is not known here, so it counts
 * as clear air.
 */
export function visibility(weather: WeatherConfig): Meters {
  if (weather.mode === 'real') return CLEAR_VISIBILITY;
  const state = weather.mode === 'preset' ? getPresetDefaults(weather.preset) : weather.custom;
  return state.visibility_km * M_PER_KM;
}

/**
 * Whether the apron outside is wet in the weather the pilot chose. Live weather is not known
 * here, so it counts as dry.
 */
export function isWetWeather(weather: WeatherConfig): boolean {
  if (weather.mode === 'real') return false;
  const state = weather.mode === 'preset' ? getPresetDefaults(weather.preset) : weather.custom;
  return /wet|puddly/.test(state.terrain_state);
}

/**
 * The wind, rain and snow outside the hangar in the weather the pilot chose, as the hangar
 * sees them. Live weather is not known here, so it counts as still and dry. Precipitation falls
 * as snow when the ground is set snowy.
 *
 * @param heading the way the aircraft's nose points, true
 */
export function outsideAir(weather: WeatherConfig, heading: Degrees): OutsideAir {
  if (weather.mode === 'real') return STILL_AIR;
  const state = weather.mode === 'preset' ? getPresetDefaults(weather.preset) : weather.custom;
  const snowing = /snowy/.test(state.terrain_state);
  // The lowest layer is the wind on the ground. It blows from its direction, so to the opposite.
  const surface = [...state.wind].sort((a, b) => a.altitude_ft - b.altitude_ft)[0];
  const speed = (surface?.speed_kts ?? 0) / KNOTS_PER_MPS;
  const to = toRadians((surface?.direction_deg ?? 0) + 180 - heading);
  return {
    rain: snowing ? 0 : state.precipitation,
    snow: snowing ? state.precipitation : 0,
    // The nose points to -z, the right wing to +x.
    wind: [speed * Math.sin(to), -speed * Math.cos(to)],
  };
}
