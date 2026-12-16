import { DataUtils } from 'three';
import type { Nits, Seconds } from '@/types/units';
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
/** Rounds of the camera's exposure loop: it settles well within this many. */
const EXPOSURE_ROUNDS = 12;

/** The luminance of each RGBA half-float pixel, in scene units. */
export function pixelLuminances(samples: Uint16Array[]): Float32Array {
  const count = samples.reduce((sum, pixels) => sum + Math.floor(pixels.length / 4), 0);
  const seen = new Float32Array(count);
  let at = 0;
  for (const pixels of samples) {
    for (let i = 0; i + 3 < pixels.length; i += 4) {
      seen[at++] = Math.max(
        0,
        luminance([
          DataUtils.fromHalfFloat(pixels[i] ?? 0),
          DataUtils.fromHalfFloat(pixels[i + 1] ?? 0),
          DataUtils.fromHalfFloat(pixels[i + 2] ?? 0),
        ])
      );
    }
  }
  return seen;
}

/**
 * The scene's average brightness as the camera's sensor reads it at this exposure: the plain
 * mean, which the meter constant in `DARKEST_METERED` is defined for, with every pixel brighter
 * than the sensor can hold counted as full (see `SATURATION`). A lamp's face in view adds what a
 * white patch of its size would, as it does in a camera that meters on its own sensor.
 */
export function meteredLuminance(seen: Float32Array, exposure: number): number {
  if (seen.length === 0) return 0;
  const full = (SATURATION * MIDDLE_GREY) / exposure;
  let sum = 0;
  for (const value of seen) sum += Math.min(value, full);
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

/** The scene brightness an exposure brings to middle grey, in real units: `exposureFor` undone. */
export function exposedLuminance(exposure: number): Nits {
  return MIDDLE_GREY / (exposure * SCENE_PER_NIT);
}

/** A scene brightness as a photographer's exposure value at ISO 100. */
export function ev100(sceneLuminance: Nits): number {
  return Math.log2((sceneLuminance * 100) / METER_CONSTANT);
}

/**
 * The exposure a camera's automatic exposure settles on for these pixels: it meters at one
 * exposure, sets the next from the reading, and meters again, as the clipped highlights count for
 * less each time the exposure rises. It starts from the mean with nothing clipped, the darkest
 * exposure, and rises to where the reading and the exposure agree.
 */
export function settledExposure(seen: Float32Array): number {
  let exposure = exposureFor(meteredLuminance(seen, 0));
  for (let round = 0; round < EXPOSURE_ROUNDS; round++) {
    const next = exposureFor(meteredLuminance(seen, exposure));
    if (Math.abs(Math.log2(next / exposure)) < 0.01) return next;
    exposure = next;
  }
  return exposure;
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
