import { DataUtils } from 'three';
import type { Nits, Seconds } from '@/types/units';
import { BRIGHTEST_HELD } from './heldLight';
import { SCENE_PER_NIT, nitsInScene } from './photometry';

/** Linear red, green, blue. */
export type Radiance = [number, number, number];

/** Rec. 709 weights: how bright each primary looks. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/** The brightness a camera's meter puts the scene's average at: middle grey. */
const MIDDLE_GREY = 0.18;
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
      // A pixel past what the buffer holds comes back as infinity, or as no number once the
      // glare pass has spread it: both are a sensor filled to the top there.
      seen[at++] = read < BRIGHTEST_HELD ? Math.max(0, read) : BRIGHTEST_HELD;
    }
  }
  return seen;
}

/** The share of a reading that comes from the subject, when it is in the frame. */
const SUBJECT_SHARE = 0.75;
/** A subject that fills less of the frame than this is not what the picture is of. */
const LEAST_SUBJECT = 0.01;
/** A pixel belongs to the subject when taking the subject away changes it by more than this share. */
const SUBJECT_CHANGE = 0.02;

/**
 * How much each pixel of a frame counts in a reading that follows its subject, as a camera's
 * meter does once it has found one: three quarters of the reading comes from the subject's own
 * pixels, evenly, and the last quarter from the whole frame. The subject's pixels are those that
 * change when it is taken out of the picture: `seen` with it, `without` the same view without.
 * With next to none of it in the frame every pixel counts alike. The weights add up to one.
 */
export function subjectWeights(seen: Float32Array, without: Float32Array): Float32Array {
  const weights = new Float32Array(seen.length);
  let subject = 0;
  for (let i = 0; i < seen.length; i++) {
    const with_ = seen[i] ?? 0;
    const bare = without[i] ?? 0;
    const changed = Math.abs(with_ - bare) > SUBJECT_CHANGE * Math.max(with_, bare);
    weights[i] = changed ? 1 : 0;
    if (changed) subject += 1;
  }
  const all = Math.max(1, seen.length);
  if (subject < LEAST_SUBJECT * all) return weights.fill(1 / all);
  for (let i = 0; i < weights.length; i++) {
    weights[i] = (1 - SUBJECT_SHARE) / all + (SUBJECT_SHARE * (weights[i] ?? 0)) / subject;
  }
  return weights;
}

/**
 * The scene's brightness as the camera's sensor reads it at this exposure: the mean, which the
 * meter constant in `DARKEST_METERED` is defined for, with every pixel brighter than the sensor
 * can hold counted as full (see `SATURATION`). A lamp's face in view adds what a white patch of
 * its size would, as it does in a camera that meters on its own sensor. With `weights` (one a
 * pixel, adding up to one, see `subjectWeights`) each pixel counts by its weight; without, all
 * count alike. `glare` is what the lens adds to each pixel by scattering the light of the others
 * (the view's own glare pass, read back at these pixels): it reaches the sensor before anything
 * is clipped, so a lamp facing the camera raises the reading round it, as it does in a camera.
 */
export function meteredLuminance(
  seen: Float32Array,
  exposure: number,
  weights?: Float32Array,
  glare?: Float32Array
): number {
  if (seen.length === 0) return 0;
  const full = (SATURATION * MIDDLE_GREY) / exposure;
  const veil = glare?.length === seen.length ? glare : null;
  const even = weights?.length === seen.length ? null : 1 / seen.length;
  let sum = 0;
  for (let i = 0; i < seen.length; i++) {
    sum += Math.min((seen[i] ?? 0) + (veil?.[i] ?? 0), full) * (even ?? weights?.[i] ?? 0);
  }
  return sum;
}

/**
 * The exposure that brings a scene of this metered brightness, in scene units, to middle grey:
 * fully, as a camera's automatic exposure does, down to the darkest scene the camera can (see
 * `DARKEST_METERED`).
 */
export function exposureFor(metered: number): number {
  return MIDDLE_GREY / Math.max(metered, nitsInScene(DARKEST_METERED));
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
 * The exposure a camera's automatic exposure settles on for these pixels (weighed by `weights`
 * when given, see `meteredLuminance`): the one at which the reading, with what the sensor cannot
 * hold counted as full, comes to middle grey. A higher exposure clips more and reads darker, so
 * there is exactly one such exposure, between the one for the reading with nothing clipped and
 * the camera's longest; it is found by halving that range, in stops. (Stepping from one reading
 * to the next gets there too, but slowly when a lamp is in the middle of the frame.)
 */
export function settledExposure(
  seen: Float32Array,
  weights?: Float32Array,
  glare?: Float32Array
): number {
  // What the picture's reading comes to at an exposure: it only rises with the exposure.
  const reading = (exposure: number) => exposure * meteredLuminance(seen, exposure, weights, glare);
  let low = exposureFor(meteredLuminance(seen, 0, weights, glare));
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
