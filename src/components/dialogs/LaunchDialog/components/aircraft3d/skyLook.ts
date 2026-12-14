import { Color } from 'three';
import type { Degrees } from '@/types/units';

/** How the outdoors looks at one moment of the day. Colours are linear. */
export interface SkyLook {
  zenith: Color;
  horizon: Color;
  /** What the sky sends in through the open door: its colour and its strength, 1 at midday. */
  daylight: Color;
  /** How brightly the ground and the trees are lit, 1 at midday. */
  light: number;
  /** How much of the stars shows, 0 to 1. */
  stars: number;
}

interface Key {
  /** The sun's height above the horizon this key stands for. */
  altitude: Degrees;
  zenith: string;
  horizon: string;
  daylight: string;
  light: number;
  stars: number;
}

/** From full night to full day, by the sun's height. Between two keys the look is blended. */
const KEYS: readonly Key[] = [
  {
    altitude: -12,
    zenith: '#020308',
    horizon: '#070b13',
    daylight: '#5a6c8f',
    light: 0.03,
    stars: 1,
  },
  {
    altitude: -4,
    zenith: '#182744',
    horizon: '#b8623a',
    daylight: '#c98a62',
    light: 0.16,
    stars: 0.35,
  },
  {
    altitude: 3,
    zenith: '#5a7aa8',
    horizon: '#eab488',
    daylight: '#ffd2a8',
    light: 0.55,
    stars: 0,
  },
  { altitude: 20, zenith: '#8fa9c6', horizon: '#cfd8e2', daylight: '#c5d2e0', light: 1, stars: 0 },
];

function look(key: Key): SkyLook {
  return {
    zenith: new Color(key.zenith),
    horizon: new Color(key.horizon),
    daylight: new Color(key.daylight),
    light: key.light,
    stars: key.stars,
  };
}

/** The look of the sky with the sun this high: night below -12 degrees, full day above 20. */
export function skyAt(sunAltitude: Degrees): SkyLook {
  const first = KEYS[0] as Key;
  const last = KEYS[KEYS.length - 1] as Key;
  if (!(sunAltitude > first.altitude)) return look(first);
  if (sunAltitude >= last.altitude) return look(last);
  const above = KEYS.findIndex((key) => key.altitude > sunAltitude);
  const from = KEYS[above - 1] as Key;
  const to = KEYS[above] as Key;
  const share = (sunAltitude - from.altitude) / (to.altitude - from.altitude);
  const a = look(from);
  const b = look(to);
  return {
    zenith: a.zenith.lerp(b.zenith, share),
    horizon: a.horizon.lerp(b.horizon, share),
    daylight: a.daylight.lerp(b.daylight, share),
    light: a.light + (b.light - a.light) * share,
    stars: a.stars + (b.stars - a.stars) * share,
  };
}

/** Midday, overcast: the look when nothing is known about the time. */
export const DAY_SKY = skyAt(90);
