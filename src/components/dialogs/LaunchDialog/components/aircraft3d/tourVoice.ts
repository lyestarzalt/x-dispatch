import logger from '@/lib/utils/loggerRenderer';
import type { Milliseconds, Seconds } from '@/types/units';
import { type TourScript, linePlayable, voiceUrl } from './tourScripts';

/** A film's lines, ready to play, by shot id (`finale` for the closing orbit). */
export type TourVoice = ReadonlyMap<string, HTMLAudioElement>;

/** A line not readable by then is left out: its shot plays silent. */
const LINE_WAIT_MS: Milliseconds = 5000;

/** One line, once the window knows how long it is; null when it cannot be read. */
function loadLine(url: string): Promise<HTMLAudioElement | null> {
  return new Promise((resolve) => {
    const line = new Audio();
    line.preload = 'auto';
    const done = () => {
      clearTimeout(timer);
      line.oncanplaythrough = null;
      line.onerror = null;
      resolve(linePlayable(line) ? line : null);
    };
    const timer = setTimeout(done, LINE_WAIT_MS);
    line.oncanplaythrough = done;
    line.onerror = done;
    line.src = url;
  });
}

/** Starts a line; one the window refuses to play is logged, and its shot plays silent. */
export function playLine(line: HTMLAudioElement, id: string): void {
  void line.play().catch((error: unknown) => {
    // A line stopped by the next cut or by the tour ending is not a fault.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    logger.renderer.warn(`Tour narration: line ${id} did not play`, error);
  });
}

/**
 * The narration of a film, every line loaded so the cuts can be timed to it. Null when the film
 * has none; a line that fails to load is left out and its shot keeps its planned length.
 */
export async function loadTourVoice(script: TourScript | null): Promise<TourVoice | null> {
  const voice = script?.voice;
  if (!script || !voice) return null;
  const ids = [...script.shots.map((shot) => shot.id), 'finale'];
  const lines = await Promise.all(ids.map((id) => loadLine(voiceUrl(voice, id))));
  const loaded = new Map<string, HTMLAudioElement>();
  ids.forEach((id, i) => {
    const line = lines[i];
    if (line) loaded.set(id, line);
  });
  if (loaded.size < ids.length) {
    logger.renderer.warn(
      `Tour narration ${voice}: ${ids.length - loaded.size} of ${ids.length} lines missing`
    );
  }
  return loaded.size > 0 ? loaded : null;
}

/** How long each line runs, by shot id. */
export function lineLengths(voice: TourVoice | null): Partial<Record<string, Seconds>> {
  return voice ? Object.fromEntries([...voice].map(([id, line]) => [id, line.duration])) : {};
}

/** Every line stopped and wound back. */
export function hushVoice(voice: TourVoice | null): void {
  voice?.forEach((line) => {
    line.pause();
    line.currentTime = 0;
  });
}
