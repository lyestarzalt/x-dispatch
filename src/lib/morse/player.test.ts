import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { morseIdent, morseTimeline } from './morse';
import { type MorseAudioContext, playMorse } from './player';

interface FakeParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
}

function fakeContext() {
  const param = (): FakeParam => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });
  const osc = {
    type: '',
    frequency: param(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const gain = { gain: param(), connect: vi.fn(), disconnect: vi.fn() };
  const ctx = {
    currentTime: 10,
    destination: {},
    createOscillator: () => osc,
    createGain: () => gain,
  } as unknown as MorseAudioContext;
  return { ctx, osc, gain };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('playMorse', () => {
  it('keys the oscillator at the station tone for each dot and dash', () => {
    const { ctx, osc, gain } = fakeContext();
    const timeline = morseTimeline(morseIdent('ET'), 100);
    playMorse(ctx, timeline, 1020);

    expect(osc.frequency.value).toBe(1020);
    expect(osc.start).toHaveBeenCalledWith(10);
    // Two tones: each is keyed up and down once.
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(4);
    // The dash starts 400 ms after the context's clock and ends 300 ms later.
    expect(gain.gain.setValueAtTime.mock.calls[2]?.[1]).toBeCloseTo(10.4, 9);
    const lastRamp = gain.gain.linearRampToValueAtTime.mock.lastCall as [number, number];
    expect(lastRamp[0]).toBe(0);
    expect(lastRamp[1]).toBeCloseTo(10.7, 9);
    expect(osc.stop.mock.calls[0]?.[0]).toBeCloseTo(10.75, 9);
  });

  it('reports the sounding tone and the end on the page clock', () => {
    const { ctx } = fakeContext();
    const timeline = morseTimeline(morseIdent('ET'), 100);
    const onTone = vi.fn();
    const onEnd = vi.fn();
    playMorse(ctx, timeline, 1020, { onTone, onEnd });

    vi.advanceTimersByTime(0);
    expect(onTone).toHaveBeenLastCalledWith(timeline.tones[0]);
    vi.advanceTimersByTime(100);
    expect(onTone).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(300);
    expect(onTone).toHaveBeenLastCalledWith(timeline.tones[1]);
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(350);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('stop silences at once, clears the highlight and never reports the end', () => {
    const { ctx, osc } = fakeContext();
    const timeline = morseTimeline(morseIdent('ET'), 100);
    const onTone = vi.fn();
    const onEnd = vi.fn();
    const playback = playMorse(ctx, timeline, 400, { onTone, onEnd });

    vi.advanceTimersByTime(50);
    playback.stop();
    expect(osc.stop).toHaveBeenCalledTimes(2);
    expect(osc.disconnect).toHaveBeenCalled();
    expect(onTone).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(2000);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onTone).toHaveBeenCalledTimes(2);
  });
});
