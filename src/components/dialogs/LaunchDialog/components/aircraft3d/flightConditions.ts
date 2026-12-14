import type { WeatherConfig } from '@/components/dialogs/LaunchDialog/weatherTypes';
import { getPresetDefaults } from '@/components/dialogs/LaunchDialog/weatherTypes';
import type { Milliseconds } from '@/types/units';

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
 * Whether the apron outside is wet in the weather the pilot chose. Live weather is not known
 * here, so it counts as dry.
 */
export function isWetWeather(weather: WeatherConfig): boolean {
  if (weather.mode === 'real') return false;
  const state = weather.mode === 'preset' ? getPresetDefaults(weather.preset) : weather.custom;
  return /wet|puddly/.test(state.terrain_state);
}
