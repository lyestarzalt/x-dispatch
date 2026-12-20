import type { Milliseconds } from '@/types/units';

/** What a traced picture is busy with, and how far along it is (null while that is not known). */
export interface TraceProgress {
  stage: 'building' | 'compiling' | 'rendering' | 'denoising';
  done: number | null;
}

/** How long a traced picture is worked on: the best follows twice the rays of the standard. */
export type TraceQuality = 'standard' | 'best';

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
