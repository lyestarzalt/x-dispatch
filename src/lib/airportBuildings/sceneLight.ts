/**
 * How an airport's buildings are lit at a moment: daylight from where the sun stands, and
 * after dark a dim blue light with the buildings' own night textures and lamps on. Night comes
 * with the same ramp as the map's other night effects (`nightFactor`).
 */
import { nightFactor, sunPosition } from '@/lib/map/solar/solarPosition';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees } from '@/types/units';

export interface SceneLight {
  /** 0 by day, 1 once it is dark. */
  night: number;
  /** Towards the sun in the scene's frame (x east, y up, z south), one unit long. */
  sunDirection: [number, number, number];
  sunIntensity: number;
  ambientIntensity: number;
  /** The light that has no direction: white by day, moonlit blue by night (`#rrggbb`). */
  ambientColor: string;
}

/** Light that reaches every face by day: enough to tell a roof from a wall without a black side. */
const DAY_AMBIENT = 1.9;
const DAY_SUN = 1.6;
/** By night the buildings stay readable as shapes under their own lights. */
const NIGHT_AMBIENT = 0.42;
const DAY_COLOUR = [255, 255, 255] as const;
const NIGHT_COLOUR = [128, 150, 205] as const;
/** The sun is never drawn lower than this, so a wall at sunset is not lit edge-on only. */
const MIN_SUN_HEIGHT: Degrees = 12;

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

export function sceneLight(timeMs: number, latitude: Degrees, longitude: Degrees): SceneLight {
  const sun = sunPosition(timeMs, latitude, longitude);
  const night = nightFactor(sun.altitude);
  const height = toRadians(Math.max(sun.altitude, MIN_SUN_HEIGHT));
  const bearing = toRadians(sun.azimuth);
  const channel = (i: 0 | 1 | 2) =>
    Math.round(mix(DAY_COLOUR[i], NIGHT_COLOUR[i], night))
      .toString(16)
      .padStart(2, '0');
  return {
    night,
    sunDirection: [
      Math.sin(bearing) * Math.cos(height),
      Math.sin(height),
      -Math.cos(bearing) * Math.cos(height),
    ],
    sunIntensity: DAY_SUN * (1 - night),
    ambientIntensity: mix(DAY_AMBIENT, NIGHT_AMBIENT, night),
    ambientColor: `#${channel(0)}${channel(1)}${channel(2)}`,
  };
}
