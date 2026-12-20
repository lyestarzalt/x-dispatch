import type { Milliseconds } from '@/types/units';

/** What a traced picture is busy with, and how far along it is (null while that is not known). */
export interface TraceProgress {
  /** `gathering` is the quick picture's one stage: the frames of its still. */
  stage: 'gathering' | 'building' | 'compiling' | 'rendering' | 'denoising';
  done: number | null;
}

/** How long a traced picture is worked on (see `TRACE_SAMPLES`). */
export type TraceQuality = 'draft' | 'standard' | 'best';
/** How large a traced picture is (see `TRACE_LONG_SIDE_PX`). */
export type TraceSize = 'small' | 'medium' | 'large';
export const TRACE_QUALITIES: readonly TraceQuality[] = ['draft', 'standard', 'best'];
export const TRACE_SIZES: readonly TraceSize[] = ['small', 'medium', 'large'];

/**
 * Rays followed for every pixel of the picture. The denoiser takes out what grain they leave,
 * and with it whatever fine detail the grain was hiding: at 32 the concrete and the roof sheets
 * came out smeared, at 256 they are sharp. A draft is for trying a view, and each step up
 * halves the grain left to the denoiser for a wait as many times longer as it has rays.
 */
export const TRACE_SAMPLES: Record<TraceQuality, number> = { draft: 64, standard: 256, best: 512 };
/** A traced picture is this many pixels on its long side: every pixel costs as much as another. */
export const TRACE_LONG_SIDE_PX: Record<TraceSize, number> = {
  small: 1280,
  medium: 1920,
  large: 2560,
};

/** What the pilot asked of a traced picture. */
export interface TraceChoice {
  size: TraceSize;
  quality: TraceQuality;
}
export const DEFAULT_TRACE_CHOICE: TraceChoice = { size: 'medium', quality: 'standard' };

/** A traced picture's size in pixels, for a view of this shape. */
export function tracedPictureSize(
  view: { width: number; height: number },
  size: TraceSize
): { width: number; height: number } {
  const scale = TRACE_LONG_SIDE_PX[size] / Math.max(1, view.width, view.height);
  return {
    width: Math.max(1, Math.round(view.width * scale)),
    height: Math.max(1, Math.round(view.height * scale)),
  };
}

/**
 * How long a picture takes to trace on a computer that followed `raysPerMs` rays a millisecond
 * the last time: its pixels times the rays each is given, at that pace.
 */
export function traceEstimate(
  picture: { width: number; height: number },
  quality: TraceQuality,
  raysPerMs: number
): Milliseconds {
  return (picture.width * picture.height * TRACE_SAMPLES[quality]) / raysPerMs;
}

/**
 * Whether this computer can trace a picture at all: it takes WebGPU, and a graphics card that
 * answers for it. Kept apart from the tracer so that asking does not load it.
 */
export async function canTracePictures(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

/** A share of a stage done, in [0, 1], and when it was read. */
export interface TraceReading {
  done: number;
  at: Milliseconds;
}

/** The share of a stage that must be done before the rest is timed from it. */
const TIMED_FROM = 0.03;

/**
 * How long the rest of a stage will take, from how fast it has gone between two readings of
 * it: null until enough of it is done to tell (the first rays wait on the graphics card being
 * prepared, which says nothing of the pace after).
 */
export function traceTimeLeft(first: TraceReading, latest: TraceReading): Milliseconds | null {
  const gained = latest.done - first.done;
  const taken = latest.at - first.at;
  if (gained < TIMED_FROM || taken <= 0) return null;
  return (taken * Math.max(0, 1 - latest.done)) / gained;
}
