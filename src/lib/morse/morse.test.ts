import { describe, expect, it } from 'vitest';
import {
  IDENT_UNIT_MS,
  identToneHz,
  morseChartText,
  morseIdent,
  morsePattern,
  morseTimeline,
} from './morse';

describe('morseIdent', () => {
  it('codes a VOR ident letter by letter', () => {
    expect(morseIdent('SFO')).toEqual([
      { char: 'S', symbols: ['.', '.', '.'] },
      { char: 'F', symbols: ['.', '.', '-', '.'] },
      { char: 'O', symbols: ['-', '-', '-'] },
    ]);
  });

  it('codes digits and ignores case and characters with no code', () => {
    expect(morseIdent('i-bh 1')).toEqual([
      { char: 'I', symbols: ['.', '.'] },
      { char: 'B', symbols: ['-', '.', '.', '.'] },
      { char: 'H', symbols: ['.', '.', '.', '.'] },
      { char: '1', symbols: ['.', '-', '-', '-', '-'] },
    ]);
    expect(morseIdent('')).toEqual([]);
  });
});

describe('morsePattern', () => {
  it('writes the chart notation with a space between letters', () => {
    expect(morsePattern(morseIdent('OTR'))).toBe('--- - .-.');
  });
});

describe('morseChartText', () => {
  it('prints middle dots and en dashes with a wider gap between letters', () => {
    expect(morseChartText(morseIdent('SDM'))).toBe('· · ·   – · ·   – –');
    expect(morseChartText([])).toBe('');
  });
});

describe('identToneHz', () => {
  it('uses the low NDB tone and the 1020 Hz VOR and ILS tone', () => {
    expect(identToneHz('NDB')).toBe(400);
    expect(identToneHz('VOR')).toBe(1020);
    expect(identToneHz('VOR-DME')).toBe(1020);
    expect(identToneHz('ILS')).toBe(1020);
    expect(identToneHz('LOC')).toBe(1020);
  });
});

describe('morseTimeline', () => {
  it('spaces dots, dashes, letters per the Morse timing rules', () => {
    // E = ., T = -: dot 1 unit, gap 3 units between letters, dash 3 units.
    const timeline = morseTimeline(morseIdent('ET'), 100);
    expect(timeline.tones).toEqual([
      { startMs: 0, durationMs: 100, charIndex: 0, symbolIndex: 0 },
      { startMs: 400, durationMs: 300, charIndex: 1, symbolIndex: 0 },
    ]);
    expect(timeline.totalMs).toBe(700);
  });

  it('keeps one unit between the symbols of a letter', () => {
    const timeline = morseTimeline(morseIdent('A'), 100);
    expect(timeline.tones.map((t) => t.startMs)).toEqual([0, 200]);
    expect(timeline.totalMs).toBe(500);
  });

  it('is empty for an ident with no code', () => {
    expect(morseTimeline([], 100)).toEqual({ tones: [], totalMs: 0 });
  });

  it('runs at about seven words per minute by default', () => {
    // PARIS (50 units) seven times in a minute: 60 000 / 350 units.
    expect(IDENT_UNIT_MS).toBeCloseTo(171, 0);
    // SFO is 31 units: ... (5) + 3 + ..-. (9) + 3 + --- (11).
    expect(morseTimeline(morseIdent('SFO')).totalMs).toBeCloseTo(31 * IDENT_UNIT_MS, 6);
  });
});
