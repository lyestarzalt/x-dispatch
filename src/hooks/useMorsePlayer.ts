import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type MorseChar,
  type MorseTone,
  identToneHz,
  morseIdent,
  morseTimeline,
} from '@/lib/morse/morse';
import { type MorsePlayback, identAudioContext, playMorse } from '@/lib/morse/player';

export interface MorsePlayer {
  chars: MorseChar[];
  playing: boolean;
  /** The dot or dash sounding now, for the highlight. */
  active: MorseTone | null;
  /** Audio is available in this window. */
  canPlay: boolean;
  play: () => void;
  stop: () => void;
  toggle: () => void;
}

/** Plays a station's ident in Morse once per press, stopping when the ident or the card goes. */
export function useMorsePlayer(ident: string, kind: string): MorsePlayer {
  const chars = useMemo(() => morseIdent(ident), [ident]);
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState<MorseTone | null>(null);
  const playbackRef = useRef<MorsePlayback | null>(null);

  const stop = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setPlaying(false);
    setActive(null);
  }, []);

  const play = useCallback(() => {
    playbackRef.current?.stop();
    const ctx = identAudioContext();
    if (!ctx || chars.length === 0) return;
    playbackRef.current = playMorse(ctx, morseTimeline(chars), identToneHz(kind), {
      onTone: setActive,
      onEnd: () => {
        playbackRef.current = null;
        setPlaying(false);
      },
    });
    setPlaying(true);
  }, [chars, kind]);

  const toggle = useCallback(() => (playing ? stop() : play()), [playing, play, stop]);

  useEffect(() => stop, [chars, stop]);

  return {
    chars,
    playing,
    active,
    canPlay: typeof AudioContext !== 'undefined',
    play,
    stop,
    toggle,
  };
}
