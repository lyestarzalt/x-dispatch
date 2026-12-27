import { describe, expect, it } from 'vitest';
import { PALETTE_RECENT_LIMIT, parsePaletteQuery, withRecent } from './query';

describe('parsePaletteQuery', () => {
  it('searches everything without a prefix', () => {
    expect(parsePaletteQuery('  eddm ')).toEqual({ scope: 'all', text: 'eddm' });
    expect(parsePaletteQuery('')).toEqual({ scope: 'all', text: '' });
  });

  it('narrows to one kind by the first character', () => {
    expect(parsePaletteQuery('>logbook')).toEqual({ scope: 'actions', text: 'logbook' });
    expect(parsePaletteQuery('@ paris')).toEqual({ scope: 'airports', text: 'paris' });
    expect(parsePaletteQuery(' #units')).toEqual({ scope: 'settings', text: 'units' });
    expect(parsePaletteQuery('>')).toEqual({ scope: 'actions', text: '' });
  });

  it('leaves a prefix character alone inside the text', () => {
    expect(parsePaletteQuery('a>b')).toEqual({ scope: 'all', text: 'a>b' });
  });
});

describe('withRecent', () => {
  it('puts the pick first and drops its older place', () => {
    expect(withRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
  });

  it('keeps only the latest few', () => {
    const many = Array.from({ length: 10 }, (_, i) => `id${i}`);
    const next = withRecent(many, 'new');
    expect(next).toHaveLength(PALETTE_RECENT_LIMIT);
    expect(next[0]).toBe('new');
  });
});
