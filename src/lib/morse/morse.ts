/**
 * Morse code for navaid identifiers. A VOR, NDB, DME or localizer keys its ident
 * every few seconds; pilots confirm the station by reading the dots and dashes
 * off the chart or listening to the tone. Timing and pitch follow ICAO Annex 10:
 * about seven words per minute, 1020 Hz for VOR and ILS, 400 Hz for an NDB.
 */
import type { Hertz, Milliseconds } from '@/types/units';

export type MorseSymbol = '.' | '-';

export interface MorseChar {
  /** The ident letter or digit, upper case. */
  char: string;
  symbols: readonly MorseSymbol[];
}

const MORSE_CODE: Readonly<Record<string, string>> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
};

/** The ident letter by letter; characters with no Morse code (a dash in `I-BH`) are dropped. */
export function morseIdent(ident: string): MorseChar[] {
  const chars: MorseChar[] = [];
  for (const raw of ident.toUpperCase()) {
    const code = MORSE_CODE[raw];
    if (code) chars.push({ char: raw, symbols: [...code] as MorseSymbol[] });
  }
  return chars;
}

/** Chart notation: `--- - .-.`, one space between letters. */
export function morsePattern(chars: readonly MorseChar[]): string {
  return chars.map((c) => c.symbols.join('')).join(' ');
}

/**
 * The pattern as a chart prints it beside the station, for a map label: middle dots and
 * en dashes (both in every basemap's glyph set), a space between symbols and a wider gap
 * between letters, so `SDM` reads `· · ·   – · ·   – –`.
 */
export function morseChartText(chars: readonly MorseChar[]): string {
  return chars
    .map((c) => c.symbols.map((s) => (s === '-' ? '\u2013' : '\u00b7')).join(' '))
    .join('   ');
}

/** The ident tone: an NDB keys the low tone, every VHF station the 1020 Hz one. */
export function identToneHz(kind: string): Hertz {
  return kind.toUpperCase().startsWith('NDB') ? 400 : 1020;
}

/** Dot length at about seven words per minute: PARIS is 50 units, so 60 000 ms / 350. */
export const IDENT_UNIT_MS: Milliseconds = 60000 / 350;

const DASH_UNITS = 3;
const SYMBOL_GAP_UNITS = 1;
const CHAR_GAP_UNITS = 3;

export interface MorseTone {
  startMs: Milliseconds;
  durationMs: Milliseconds;
  /** Index into the `MorseChar[]` the timeline was built from, and the symbol within it. */
  charIndex: number;
  symbolIndex: number;
}

export interface MorseTimeline {
  tones: MorseTone[];
  /** When the last tone ends. */
  totalMs: Milliseconds;
}

/** When each dot and dash sounds, from time zero, with the standard gaps between them. */
export function morseTimeline(
  chars: readonly MorseChar[],
  unitMs: Milliseconds = IDENT_UNIT_MS
): MorseTimeline {
  const tones: MorseTone[] = [];
  let cursor = 0;
  chars.forEach((char, charIndex) => {
    if (charIndex > 0) cursor += CHAR_GAP_UNITS * unitMs;
    char.symbols.forEach((symbol, symbolIndex) => {
      if (symbolIndex > 0) cursor += SYMBOL_GAP_UNITS * unitMs;
      const durationMs = (symbol === '-' ? DASH_UNITS : 1) * unitMs;
      tones.push({ startMs: cursor, durationMs, charIndex, symbolIndex });
      cursor += durationMs;
    });
  });
  return { tones, totalMs: cursor };
}
