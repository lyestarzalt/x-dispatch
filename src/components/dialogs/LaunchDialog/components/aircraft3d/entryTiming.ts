import type { Milliseconds } from '@/types/units';

/** What happens between asking for the 3D preview and its picture being whole. */
export type EntryStep =
  /** The aircraft, hangar and apron as the main process read them, arrived in the window. */
  | 'aircraftFiles'
  | 'hangarFiles'
  | 'apronFiles'
  /** Each turned into meshes, its textures decoded. */
  | 'aircraftBuilt'
  | 'hangarBuilt'
  | 'apronBuilt'
  /** The first frame drawn at all. */
  | 'firstFrame'
  /** The hall's light probes, reflections and lamp shadows taken for the first time. */
  | 'hallLit'
  /** The hall's light has stopped changing. */
  | 'lightSettled'
  /** A frame that held the window up (see `SLOW_FRAME_MS`). */
  | 'slowFrame';

export interface EntryMark {
  step: EntryStep;
  /** Since the preview was asked for. */
  atMs: Milliseconds;
  /** How long the step itself took, where that is known. */
  tookMs?: Milliseconds;
  /** Of `tookMs`, the part the main process spent reading the files. */
  readMs?: Milliseconds;
}

/** A frame this long is felt as a hitch: three frames of a 60 Hz screen. */
export const SLOW_FRAME_MS: Milliseconds = 50;
/** Slow frames kept: enough to see where the hitches are without filling the panel. */
const MOST_SLOW_FRAMES = 24;

/**
 * The marks of one entry into the 3D preview. Every step but a slow frame is marked once, the
 * first time it happens after `start`.
 */
export function createEntryTimeline(now: () => Milliseconds): {
  start: () => void;
  mark: (step: EntryStep, detail?: Pick<EntryMark, 'tookMs' | 'readMs'>) => void;
  /** Notes a frame that took this long to draw, slow or not. */
  frame: (tookMs: Milliseconds) => void;
  read: () => EntryMark[];
} {
  let startedAt = now();
  let marks: EntryMark[] = [];
  const mark = (step: EntryStep, detail: Pick<EntryMark, 'tookMs' | 'readMs'> = {}) => {
    if (step !== 'slowFrame' && marks.some((made) => made.step === step)) return;
    marks = [...marks, { step, atMs: now() - startedAt, ...detail }];
  };
  return {
    start: () => {
      startedAt = now();
      marks = [];
    },
    mark,
    frame: (tookMs) => {
      mark('firstFrame', { tookMs });
      const slow = marks.filter((made) => made.step === 'slowFrame').length;
      if (tookMs >= SLOW_FRAME_MS && slow < MOST_SLOW_FRAMES) mark('slowFrame', { tookMs });
    },
    read: () => marks,
  };
}

/** The entry now under way, or the last one: read by the developer panel's 3D tab. */
export const entryTimeline = createEntryTimeline(() => performance.now());
