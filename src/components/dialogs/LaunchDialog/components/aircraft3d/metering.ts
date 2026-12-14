import { DataUtils } from 'three';
import type { Seconds } from '@/types/units';

/** Linear red, green, blue. */
export type Radiance = [number, number, number];

/** Rec. 709 weights: how bright each primary looks. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/** The brightness the average of the scene is exposed to, as a camera's meter does. */
const MIDDLE_GREY = 0.17;
/** The meter never corrects by more than this: a dark hall stays darker than a daylit one. */
const EXPOSURE_RANGE = [0.6, 1.8] as const;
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
 * The exposure that brings a scene of this mean radiance to middle grey, kept halfway (in stops)
 * between no correction and a full one so that opening the door still reads as more light.
 */
export function exposureFor(mean: Radiance): number {
  const level = luminance(mean);
  if (!(level > 0)) return 1;
  const half = Math.sqrt(MIDDLE_GREY / level);
  return Math.min(EXPOSURE_RANGE[1], Math.max(EXPOSURE_RANGE[0], half));
}

/** Moves a value towards its goal as the eye adapts: most of the way in `ADAPTATION_S`. */
export function adapt(current: number, goal: number, deltaS: Seconds): number {
  const next = goal + (current - goal) * Math.exp(-deltaS / ADAPTATION_S);
  return Math.abs(next - goal) < 0.002 ? goal : next;
}
