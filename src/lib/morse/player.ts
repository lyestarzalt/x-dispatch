/**
 * Keys a Morse timeline on a Web Audio oscillator, the way a receiver sounds a
 * station's ident. Gain ramps of a few milliseconds at each edge keep the keying
 * free of clicks. The highlight callback follows the tones on the page's clock,
 * which is close enough to the audio clock for the eye.
 */
import type { Hertz, Milliseconds } from '@/types/units';
import type { MorseTimeline, MorseTone } from './morse';

/** Keying ramp at each edge of a tone. */
const EDGE_MS: Milliseconds = 5;
/** Well under full scale: an ident is a background tone, not an alarm. */
const TONE_GAIN = 0.25;
/** Margin after the last tone before the oscillator is stopped. */
const TAIL_MS: Milliseconds = 50;

export interface MorsePlayback {
  /** Silences the tone at once and clears the highlight. */
  stop(): void;
}

export interface MorsePlaybackEvents {
  /** The tone sounding now, null in a gap or at the end. */
  onTone?: (tone: MorseTone | null) => void;
  /** The timeline has played to the end (not called after `stop`). */
  onEnd?: () => void;
}

/** The subset of `AudioContext` the keyer uses, so tests can stand in a fake. */
export type MorseAudioContext = Pick<
  AudioContext,
  'currentTime' | 'createOscillator' | 'createGain' | 'destination'
>;

export function playMorse(
  ctx: MorseAudioContext,
  timeline: MorseTimeline,
  toneHz: Hertz,
  events: MorsePlaybackEvents = {}
): MorsePlayback {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = toneHz;
  gain.gain.value = 0;
  osc.connect(gain);
  gain.connect(ctx.destination);

  const t0 = ctx.currentTime;
  const edge = EDGE_MS / 1000;
  for (const tone of timeline.tones) {
    const start = t0 + tone.startMs / 1000;
    const end = start + tone.durationMs / 1000;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(TONE_GAIN, start + edge);
    gain.gain.setValueAtTime(TONE_GAIN, end - edge);
    gain.gain.linearRampToValueAtTime(0, end);
  }
  osc.start(t0);
  osc.stop(t0 + (timeline.totalMs + TAIL_MS) / 1000);

  const timers: ReturnType<typeof setTimeout>[] = [];
  if (events.onTone) {
    const { onTone } = events;
    for (const tone of timeline.tones) {
      timers.push(setTimeout(() => onTone(tone), tone.startMs));
      timers.push(setTimeout(() => onTone(null), tone.startMs + tone.durationMs));
    }
  }
  let ended = false;
  timers.push(
    setTimeout(() => {
      ended = true;
      release();
      events.onEnd?.();
    }, timeline.totalMs + TAIL_MS)
  );

  function release(): void {
    for (const timer of timers) clearTimeout(timer);
    timers.length = 0;
    osc.disconnect();
    gain.disconnect();
  }

  return {
    stop() {
      if (ended) return;
      ended = true;
      release();
      try {
        osc.stop();
      } catch {
        // Already stopped: a second stop() throws InvalidStateError.
      }
      events.onTone?.(null);
    },
  };
}

let sharedContext: AudioContext | null = null;

/** One `AudioContext` for the window, created on first use, resumed on each (autoplay policy). */
export function identAudioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  sharedContext ??= new AudioContext();
  if (sharedContext.state === 'suspended') void sharedContext.resume();
  return sharedContext;
}
