import { Color } from 'three';
import type { Degrees } from '@/types/units';
import { type Direction, type Rgb, SKY_VIEW, directionAt, skyView, sunlight } from './atmosphere';

/**
 * Daylight is a million times brighter than a moonless night, and a screen shows a few hundred
 * to one. As the eye does, the picture takes up most of that change itself: this share of it,
 * counted in stops. What is left is how much darker dusk and night are drawn than day.
 */
const EYE_ADAPTS = 0.78;
/** Level ground under a clear sky with the sun 60 degrees up, the sun above the air being 1. */
const MIDDAY_ON_GROUND = 0.78;
/** What a clear midday is drawn at: sunlit concrete comes out just under white. */
const MIDDAY_DRAWN = 8;
/** Starlight and airglow on the ground on a moonless night, on the same scale, and its colour. */
const NIGHT_ON_GROUND = 1.2e-7;
const NIGHT_TINT: Rgb = [0.55, 0.7, 1];
/**
 * The underside of cloud, as a share of the light on its top: thin fair-weather cloud is lit
 * through, a thick deck lets a third of that down.
 */
const CLOUD_PASSES = { thin: 0.6, thick: 0.2 } as const;
/** A few clouds: the cover when the weather is not known. */
export const FEW_CLOUDS = 0.25;
/**
 * Shade outdoors is lit by more than the sky: the sunlit ground and walls around send this share
 * of what falls on them back into it. Without it the hangar's shadow on the apron is pure sky blue.
 */
const SURROUNDINGS_RETURN = 0.12;
const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
/** Rows of the sky table, from the horizon up, that an open door mostly looks at. */
const LOW_SKY_ROWS = 8;

/** Where the sun stands as seen from the hangar. */
export interface SunPlace {
  /** Above the horizon; negative once it has set. */
  altitude: Degrees;
  /** Clockwise from the way the aircraft's nose points, [0, 360). */
  bearing: Degrees;
}

/**
 * How the outdoors looks at one moment: the sun, the sky and the cloud, all from one model of
 * the air (see `atmosphere.ts`) and all on the scale they are drawn at, so that what lights the
 * apron, what comes in through the door and what the paint reflects agree with each other.
 * Colours are linear.
 */
export interface SkyLook {
  /** Towards the sun: the door is towards -z, up is +y. Points below the ground at night. */
  sunDirection: Direction;
  /** Sunlight on a surface that faces the sun: black once it has set or behind a full deck. */
  sun: Color;
  /**
   * The light on level ground that is not the sun's own beam: the whole sky, cloud included,
   * and what the sunlit surroundings send back.
   */
  ambient: Color;
  /** The sky near the horizon, averaged: what an open door looks out at above the ground. */
  lowSky: Color;
  /**
   * The clear sky by direction, four numbers a cell (see `SkyView`): `air` as it is, `haze` to
   * be multiplied by the haze's phase.
   */
  air: Float32Array;
  haze: Float32Array;
  /** The underside of the cloud. */
  cloud: Color;
  /** How much of the sky the cloud covers, 0 to 1. */
  cover: number;
  /** The sky with no sun in it: starlight. */
  night: Color;
  /** How much of the stars shows, 0 to 1. */
  stars: number;
  /** How much darker than midday the ground is drawn, 0 at midday to nearly 1 at night. */
  dark: number;
}

function luma(color: Rgb): number {
  return color[0] * LUMA[0] + color[1] * LUMA[1] + color[2] * LUMA[2];
}

/** Stars come out as the sun passes 2 degrees below the horizon and are all there by 12. */
function starsAt(sunAltitude: Degrees): number {
  return Math.min(1, Math.max(0, (-sunAltitude - 2) / 10));
}

/**
 * The look of the outdoors with the sun there and this much cloud.
 *
 * @param cover the share of the sky under cloud, 0 to 1
 */
export function skyAt(sun: SunPlace, cover: number = FEW_CLOUDS): SkyLook {
  const clear = skyView(sun.altitude);
  const beam = sunlight(sun.altitude);
  const height = Math.max(0, Math.sin((sun.altitude * Math.PI) / 180));
  // Cloud is lit from above by the sun and the sky, and passes part of that down.
  const passes = CLOUD_PASSES.thin + (CLOUD_PASSES.thick - CLOUD_PASSES.thin) * cover;
  const cloud = beam.map(
    (value, c) => ((value * height + (clear.onGround[c] as number)) * passes) / Math.PI
  ) as Rgb;
  const direct = beam.map((value) => value * (1 - cover)) as Rgb;
  const fromSky = clear.onGround.map(
    (value, c) => value * (1 - cover) + (cloud[c] as number) * Math.PI * cover
  ) as Rgb;
  const ambient = fromSky.map(
    (value, c) => value + SURROUNDINGS_RETURN * ((direct[c] as number) * height + value)
  ) as Rgb;
  const night = NIGHT_TINT.map((tint) => (tint * NIGHT_ON_GROUND) / Math.PI) as Rgb;
  const onGround = luma(direct) * height + luma(ambient) + NIGHT_ON_GROUND;
  // One exposure for everything outdoors, so the colours keep their balance.
  const drawn = MIDDAY_DRAWN * (MIDDAY_ON_GROUND / onGround) ** EYE_ADAPTS;
  const color = (value: Rgb, plus: Rgb = [0, 0, 0]) =>
    new Color(
      ((value[0] as number) + plus[0]) * drawn,
      ((value[1] as number) + plus[1]) * drawn,
      ((value[2] as number) + plus[2]) * drawn
    );

  const lowSky: Rgb = [0, 0, 0];
  const cells = LOW_SKY_ROWS * SKY_VIEW.width;
  for (let cell = 0; cell < cells; cell++) {
    for (let c = 0; c < 3; c++) {
      lowSky[c] = (lowSky[c] as number) + (clear.air[cell * 4 + c] as number) / cells;
    }
  }
  const lowSkyClouded = lowSky.map(
    (value, c) => value * (1 - cover) + (cloud[c] as number) * cover
  ) as Rgb;

  return {
    sunDirection: directionAt(sun.altitude, sun.bearing),
    sun: color(direct),
    ambient: color(ambient, night.map((value) => value * Math.PI) as Rgb),
    lowSky: color(lowSkyClouded, night),
    air: clear.air.map((value) => value * drawn),
    haze: clear.haze.map((value) => value * drawn),
    cloud: color(cloud, night),
    cover,
    night: color(night),
    stars: starsAt(sun.altitude),
    dark: 1 - (onGround / MIDDAY_ON_GROUND) ** (1 - EYE_ADAPTS),
  };
}

let midday: SkyLook | null = null;
/** A fine midday with the sun behind the left wing: the look when the place or hour is not known. */
export function daySky(): SkyLook {
  midday ??= skyAt({ altitude: 50, bearing: 225 });
  return midday;
}
