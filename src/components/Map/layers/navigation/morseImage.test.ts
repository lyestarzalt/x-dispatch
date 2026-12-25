import { describe, expect, it } from 'vitest';
import { morseIdent } from '@/lib/morse/morse';
import { morseBars, morseImageId, parseMorseImageId } from './morseImage';

describe('morseBars', () => {
  it('lays dots and dashes on one line, a dash three dots long, letters set apart', () => {
    // A is dot dash, N is dash dot.
    const { bars, width } = morseBars(morseIdent('AN'));
    expect(bars).toEqual([
      { x: 0, width: 3 },
      { x: 5, width: 9 },
      { x: 20, width: 9 },
      { x: 31, width: 3 },
    ]);
    expect(width).toBe(34);
  });

  it('is empty for an ident with no Morse', () => {
    expect(morseBars(morseIdent('-'))).toEqual({ bars: [], width: 0 });
  });
});

describe('morseImageId', () => {
  it('round-trips the ident and the colour', () => {
    const id = morseImageId('yyz', '#0088FF');
    expect(id).toBe('morse:YYZ:#0088FF');
    expect(parseMorseImageId(id)).toEqual({ ident: 'YYZ', color: '#0088FF' });
  });

  it('asks for no image when the ident has no Morse', () => {
    expect(morseImageId('-', '#0088FF')).toBe('');
  });

  it('leaves other images alone', () => {
    expect(parseMorseImageId('navaid-vor')).toBeNull();
  });
});
