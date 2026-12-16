import type { Milliseconds, Seconds } from '@/types/units';

/** A gap longer than this between two frames is a pause, not a slow frame. */
const LONGEST_FRAME_S: Seconds = 0.25;
/** Enough frames to know the middle one: about a quarter of a minute of turning. */
const MOST_SAMPLES = 900;

/** What one visit to the 3D preview measured, for the summary sent when it is left. */
export interface PreviewStats {
  /** Time between frames while the view was being moved. */
  frameMs: Milliseconds[];
  /** The graphics card dropped the view. */
  contextLost: boolean;
  /** The graphics card as the browser names it, when it does. */
  renderer: string | null;
  /** How many pixels the last frame noted was drawn at. */
  pixels: number;
}

export function createPreviewStats(): PreviewStats {
  return { frameMs: [], contextLost: false, renderer: null, pixels: 0 };
}

/** The graphics card drawing into this context, as the browser names it, when it does. */
export function cardName(context: WebGLRenderingContext): string | null {
  const names = context.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = names ? context.getParameter(names.UNMASKED_RENDERER_WEBGL) : null;
  return typeof name === 'string' ? name : null;
}

/** Notes the graphics card drawing the view, as the browser names it. */
export function noteCard(stats: PreviewStats, context: WebGLRenderingContext): void {
  stats.renderer = cardName(context);
}

/** Notes the time since the frame before, when both belong to one movement. */
export function noteFrame(stats: PreviewStats, deltaS: Seconds, pixels: number): void {
  stats.pixels = pixels;
  if (deltaS <= 0 || deltaS > LONGEST_FRAME_S || stats.frameMs.length >= MOST_SAMPLES) return;
  stats.frameMs.push(deltaS * 1000);
}

/** The middle frame time, or null when too few frames were drawn to say. */
export function medianFrameMs(stats: PreviewStats): Milliseconds | null {
  if (stats.frameMs.length < 30) return null;
  const sorted = [...stats.frameMs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}
