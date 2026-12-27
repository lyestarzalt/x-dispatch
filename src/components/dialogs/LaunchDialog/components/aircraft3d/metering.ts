import { DataUtils, MeshStandardMaterial } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Lux, Meters, Nits, Seconds } from '@/types/units';
import { lightFromHall } from './hallLight';
import { BRIGHTEST_HELD } from './heldLight';
import { SCENE_PER_NIT, nitsInScene } from './photometry';

/** Linear red, green, blue. */
export type Radiance = [number, number, number];

/** Rec. 709 weights: how bright each primary looks. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/** The brightness a camera's meter puts the scene's average at: middle grey. */
const MIDDLE_GREY = 0.18;
/**
 * A photographer's grey card: a matt surface that sends back the share of the light on it that
 * the meter calls middle grey. Drawn in place of every surface, it shows the light falling on
 * each, whatever the surface itself is made of, lit by the lamps, the sun and the hall's bounce
 * light as the real surfaces are.
 */
export function createGreyCard(): MeshStandardMaterial {
  const card = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  card.color.setRGB(MIDDLE_GREY, MIDDLE_GREY, MIDDLE_GREY);
  card.onBeforeCompile = lightFromHall;
  card.customProgramCacheKey = () => 'grey-card';
  return card;
}

/** The reflected-light meter constant most camera makers use, in cd s / m² ISO. */
const METER_CONSTANT = 12.5;
/**
 * The darkest scene the camera can still bring up to middle grey: a hand-held camera at its
 * longest exposure and highest gain, 1/30 s at f/2.8 and ISO 3200 (EV 2.9 at ISO 100, with the
 * meter constant above). Anything darker is drawn darker, as night is.
 */
const DARKEST_METERED: Nits = 0.92;
/** The eye's time to get used to a change of light. */
const ADAPTATION_S: Seconds = 0.7;

/**
 * How much of the light a camera lens scatters round where it falls, spread over every scale up
 * to the whole picture so that it fades away from the light as a lens's glare does. Taken from
 * all of the picture alike, so it is the same at any exposure: only what is far brighter than its
 * surroundings (a lamp, the sun) shows a halo. The meter reads it too (see `meteredLuminance`).
 */
export const LENS_GLARE = 0.005;

/** The mean of RGBA half-float pixels, as read back from a render target. */
export function meanRadiance(pixels: Uint16Array): Radiance {
  const sum: Radiance = [0, 0, 0];
  const count = Math.floor(pixels.length / 4);
  for (let i = 0; i < count; i++) {
    sum[0] += DataUtils.fromHalfFloat(pixels[i * 4] ?? 0);
    sum[1] += DataUtils.fromHalfFloat(pixels[i * 4 + 1] ?? 0);
    sum[2] += DataUtils.fromHalfFloat(pixels[i * 4 + 2] ?? 0);
  }
  const n = Math.max(1, count);
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

export function luminance(radiance: Radiance): number {
  return radiance[0] * LUMA[0] + radiance[1] * LUMA[1] + radiance[2] * LUMA[2];
}

/**
 * How far above middle grey the sensor saturates: ISO 12232 sets a camera's speed so that
 * saturation is 78/10 of the exposure that gives middle grey (about three stops).
 */
const SATURATION = 78 / 10;
/** Halvings of the range of exposures: enough to bring forty stops to a ten-thousandth of one. */
const EXPOSURE_ROUNDS = 24;

/**
 * A pixel past what the buffer holds comes back as infinity, or as no number once the glare
 * pass has spread it: both are a sensor filled to the top there.
 */
function held(read: number): number {
  return read < BRIGHTEST_HELD ? Math.max(0, read) : BRIGHTEST_HELD;
}

/** The luminance of each RGBA half-float pixel, in scene units. */
export function pixelLuminances(samples: Uint16Array[]): Float32Array {
  const count = samples.reduce((sum, pixels) => sum + Math.floor(pixels.length / 4), 0);
  const seen = new Float32Array(count);
  let at = 0;
  for (const pixels of samples) {
    for (let i = 0; i + 3 < pixels.length; i += 4) {
      const read = luminance([
        DataUtils.fromHalfFloat(pixels[i] ?? 0),
        DataUtils.fromHalfFloat(pixels[i + 1] ?? 0),
        DataUtils.fromHalfFloat(pixels[i + 2] ?? 0),
      ]);
      seen[at++] = held(read);
    }
  }
  return seen;
}

/**
 * The luminance of each pixel a surface was drawn to (alpha set), of RGBA half-float pixels read
 * back from a picture cleared to nothing: the empty pixels round the subject are left out.
 */
export function drawnLuminances(pixels: Uint16Array): Float32Array {
  const drawn: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (!(DataUtils.fromHalfFloat(pixels[i + 3] ?? 0) >= 0.5)) continue;
    drawn.push(
      held(
        luminance([
          DataUtils.fromHalfFloat(pixels[i] ?? 0),
          DataUtils.fromHalfFloat(pixels[i + 1] ?? 0),
          DataUtils.fromHalfFloat(pixels[i + 2] ?? 0),
        ])
      )
    );
  }
  return Float32Array.from(drawn);
}

/** The mean of a reading, 0 for an empty one. */
export function meanOf(seen: Float32Array): number {
  let sum = 0;
  for (const value of seen) sum += value;
  return seen.length > 0 ? sum / seen.length : 0;
}

/**
 * How far from the middle of a ball of this `radius` a camera with this field of view (top to
 * bottom) and `aspect` (width over height) stands to see all of it, edge to edge on its
 * narrower side.
 */
export function distanceToSeeWhole(radius: Meters, fieldOfView: Degrees, aspect: number): Meters {
  const half = toRadians(fieldOfView) / 2;
  const narrower = Math.min(half, Math.atan(Math.tan(half) * aspect));
  return radius / Math.sin(narrower);
}

/**
 * The scene's brightness as the camera's sensor reads it at this exposure: the mean, which the
 * meter constant in `DARKEST_METERED` is defined for, with every pixel brighter than the sensor
 * can hold counted as full (see `SATURATION`). `veil` is what the lens lays over the picture by
 * scattering its light (the mean of the view's own glare pass): it reaches the sensor with the
 * light from the subject and before anything is clipped, so a lamp facing the camera raises the
 * reading, as it does in a camera.
 */
export function meteredLuminance(seen: Float32Array, exposure: number, veil = 0): number {
  if (seen.length === 0) return 0;
  const full = (SATURATION * MIDDLE_GREY) / exposure;
  let sum = 0;
  for (const value of seen) sum += Math.min(value + veil, full);
  return sum / seen.length;
}

/**
 * The exposure that brings a scene of this metered brightness, in scene units, to middle grey:
 * fully, as a camera's automatic exposure does, down to the darkest scene the camera can (see
 * `DARKEST_METERED`).
 */
export function exposureFor(metered: number): number {
  return MIDDLE_GREY / Math.max(metered, nitsInScene(DARKEST_METERED));
}

/**
 * The light an exposure is set for, as an incident-light meter reads it: the illuminance that
 * brings a matt grey card facing it to middle grey. The card sends back its share of the light
 * over π (Lambert), so its luminance is `0.18 * illuminance / π`, and the exposure brings that
 * to 0.18.
 */
export function incidentForExposure(exposure: number): Lux {
  return Math.PI / (exposure * SCENE_PER_NIT);
}

/** The scene brightness an exposure brings to middle grey, in real units: `exposureFor` undone. */
export function exposedLuminance(exposure: number): Nits {
  return MIDDLE_GREY / (exposure * SCENE_PER_NIT);
}

/** A scene brightness as a photographer's exposure value at ISO 100. */
export function ev100(sceneLuminance: Nits): number {
  return Math.log2((sceneLuminance * 100) / METER_CONSTANT);
}

/**
 * The exposure a camera's automatic exposure settles on for these pixels (with `veil` over them,
 * see `meteredLuminance`): the one at which the reading, with what the sensor cannot
 * hold counted as full, comes to middle grey. A higher exposure clips more and reads darker, so
 * there is exactly one such exposure, between the one for the reading with nothing clipped and
 * the camera's longest; it is found by halving that range, in stops. (Stepping from one reading
 * to the next gets there too, but slowly when a lamp is in the middle of the frame.)
 */
export function settledExposure(seen: Float32Array, veil = 0): number {
  // What the picture's reading comes to at an exposure: it only rises with the exposure.
  const reading = (exposure: number) => exposure * meteredLuminance(seen, exposure, veil);
  let low = exposureFor(meteredLuminance(seen, 0, veil));
  let high = exposureFor(0);
  // Nothing clipped: the plain reading already stands.
  if (reading(low) >= MIDDLE_GREY * (1 - 1e-9)) return low;
  if (reading(high) <= MIDDLE_GREY) return high;
  for (let round = 0; round < EXPOSURE_ROUNDS && Math.log2(high / low) > 1e-4; round++) {
    const middle = Math.sqrt(low * high);
    if (reading(middle) < MIDDLE_GREY) low = middle;
    else high = middle;
  }
  return Math.sqrt(low * high);
}

/**
 * Moves an exposure towards its goal as the eye adapts: most of the way in `ADAPTATION_S`,
 * evenly in stops, so a door opened on daylight takes as long to get used to as one shut on it.
 */
export function adapt(current: number, goal: number, deltaS: Seconds): number {
  const stops = Math.log2(goal / current);
  const next = goal / 2 ** (stops * Math.exp(-deltaS / ADAPTATION_S));
  return Math.abs(Math.log2(next / goal)) < 0.01 ? goal : next;
}

/** What the camera's meter knows on a frame, to decide whether to take a reading. */
export interface MeterMoment {
  /** The exposure is held where it is; only a snap is metered. */
  held: boolean;
  /** A reading is asked for at once (a cut to another view). */
  snap: boolean;
  /** No reading has been taken yet. */
  first: boolean;
  /** The light changed since the last reading. */
  due: boolean;
  /** The camera moved, turned or zoomed since the last reading. */
  changed: boolean;
  /** The camera did not move since the frame before. */
  atRest: boolean;
}

/**
 * Whether the camera's meter takes a reading on this frame. The first reading and a snapped one
 * are taken at once; every other waits until the camera stops. A reading is fetched from the
 * graphics card, which waits for every frame queued before it: taken while the camera turned,
 * it held the window up for 70 ms five times a second.
 */
export function meterWanted(moment: MeterMoment): boolean {
  if (moment.held) return moment.snap;
  return moment.snap || moment.first || ((moment.due || moment.changed) && moment.atRest);
}
