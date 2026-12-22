import { Color } from 'three';
import type { Degrees, Meters } from '@/types/units';
import { type Direction, type Rgb, SKY_VIEW, directionAt, skyView, sunlight } from './atmosphere';
import { SOLAR_ILLUMINANCE, luxInScene } from './photometry';

/**
 * How dark the outdoors is, as a share from 0 at midday to nearly 1 at night (see `SkyLook.dark`):
 * the light on the ground as a power of its midday figure. Taxiway lights and floodlights switch
 * on by it. It says when it is dark, not how the picture is drawn.
 */
const DARKNESS_POWER = 0.22;
/** Level ground under a clear sky with the sun 60 degrees up, the sun above the air being 1. */
const MIDDAY_ON_GROUND = 0.78;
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

/**
 * What is left of a mark's contrast at the distance called the visibility: the 5% of the World
 * Meteorological Organization's meteorological optical range, which reported visibility is.
 */
const CONTRAST_AT_VISIBILITY = 0.05;
/** The air when the weather is not known: the visibility of the app's own clear weather. */
export const CLEAR_VISIBILITY: Meters = 50_000;

/**
 * How much of the light the air takes out of a line of sight per metre (Koschmieder): what gets
 * through a distance `d` is `exp(-extinction * d)`, and the rest is the air's own light.
 */
export function extinctionFor(visibility: Meters): number {
  return -Math.log(CONTRAST_AT_VISIBILITY) / Math.max(visibility, 1);
}

/** Where the sun stands as seen from the hangar. */
export interface SunPlace {
  /** Above the horizon; negative once it has set. */
  altitude: Degrees;
  /** Clockwise from the way the aircraft's nose points, [0, 360). */
  bearing: Degrees;
}

/**
 * How the outdoors looks at one moment: the sun, the sky and the cloud, all from one model of
 * the air (see `atmosphere.ts`) and all in their real figures on the preview's one scale (see
 * `SCENE_PER_NIT`): light falling on a surface in lux, the sky's own brightness in cd/m². So
 * what lights the apron, what comes in through the door, what the paint reflects and the hall's
 * lamps all agree, and the camera's exposure alone decides how bright the picture is.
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
  /** Towards the moon, as `sunDirection`; null when its place is not known. */
  moonDirection: Direction | null;
  /** How dark it is outdoors, 0 at midday to nearly 1 at night (see `DARKNESS_POWER`). */
  dark: number;
  /** What the air takes out of a line of sight, per metre (see `extinctionFor`). */
  extinction: number;
}

/** How bright a linear colour looks (Rec. 709 weights). */
export function luma(color: Rgb): number {
  return color[0] * LUMA[0] + color[1] * LUMA[1] + color[2] * LUMA[2];
}

/**
 * The look of the outdoors with the sun there and this much cloud.
 *
 * @param cover the share of the sky under cloud, 0 to 1
 * @param moon where the moon stands; it is drawn, and gives no light of its own here
 * @param visibility how far one sees in the weather
 */
/**
 * What a clear sky gives, on the preview's scale, measured from the sky that is drawn (see
 * `LibrarySky`): the sun's light on a face turned to it, the sky's on level ground, and the
 * sky's own brightness just above the horizon.
 */
export interface ClearSky {
  sun: Rgb;
  onGround: Rgb;
  lowSky: Rgb;
}

export function skyAt(
  sun: SunPlace,
  cover: number = FEW_CLOUDS,
  moon?: SunPlace,
  visibility: Meters = CLEAR_VISIBILITY,
  measured?: ClearSky | null
): SkyLook {
  // The model's unit is the sun above the air: its real figure, on the preview's scale.
  const drawn = luxInScene(SOLAR_ILLUMINANCE);
  const inModel = (value: Rgb) => value.map((each) => each / drawn) as Rgb;
  const model = skyView(sun.altitude);
  // Until the drawn sky has been measured, the preview's own model of it stands in.
  const clear = measured ? { ...model, onGround: inModel(measured.onGround) } : model;
  const beam = measured ? inModel(measured.sun) : sunlight(sun.altitude);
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
  const color = (value: Rgb, plus: Rgb = [0, 0, 0]) =>
    new Color(
      ((value[0] as number) + plus[0]) * drawn,
      ((value[1] as number) + plus[1]) * drawn,
      ((value[2] as number) + plus[2]) * drawn
    );

  const lowSky: Rgb = measured ? inModel(measured.lowSky) : [0, 0, 0];
  const cells = measured ? 0 : LOW_SKY_ROWS * SKY_VIEW.width;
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
    moonDirection: moon ? directionAt(moon.altitude, moon.bearing) : null,
    dark: 1 - Math.min(1, onGround / MIDDAY_ON_GROUND) ** DARKNESS_POWER,
    extinction: extinctionFor(visibility),
  };
}

/** Where the sun stands when the flight's place and time are not known. */
export const MIDDAY_SUN: SunPlace = { altitude: 50, bearing: 225 };

let midday: SkyLook | null = null;
/** A fine midday with the sun behind the left wing: the look when the place or hour is not known. */
export function daySky(): SkyLook {
  midday ??= skyAt(MIDDAY_SUN);
  return midday;
}
