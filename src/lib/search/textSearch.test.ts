import { describe, expect, it } from 'vitest';
import { foldText, matchRanges, prepareDocuments, searchDocuments } from './textSearch';

const docs = prepareDocuments(
  [
    { id: 'altitude', title: 'Altitude', tab: 'Units', description: '' },
    { id: 'terrain', title: '3D terrain', tab: 'Map', description: 'Shows mountains in relief.' },
    { id: 'language', title: 'Language', tab: 'Appearance', description: '' },
    { id: 'zoom', title: 'Interface zoom', tab: 'Appearance', description: 'Scales the window.' },
    { id: 'reglages', title: 'Réglages du vol', tab: 'Vols', description: '' },
    { id: 'units', title: 'Units', tab: 'Units', description: 'Distance, altitude and speed.' },
  ].map((item) => ({
    item: item.id,
    fields: [
      { text: item.title, weight: 1 },
      { text: item.tab, weight: 0.4 },
      { text: item.description, weight: 0.2 },
    ],
  }))
);

const find = (query: string, limit = 10) => searchDocuments(docs, query, limit);

describe('foldText', () => {
  it('drops accents and case', () => {
    expect(foldText('Réglages ÉTÉ')).toBe('reglages ete');
  });
});

describe('searchDocuments', () => {
  it('matches nothing for an empty query', () => {
    expect(find('')).toEqual([]);
    expect(find('   ')).toEqual([]);
  });

  it('puts a title hit above a description hit', () => {
    expect(find('altitude')).toEqual(['altitude', 'units']);
  });

  it('needs every word, in any field', () => {
    expect(find('appearance zoom')).toEqual(['zoom']);
    expect(find('zoom nothing')).toEqual([]);
  });

  it('finds a word that starts inside the title', () => {
    expect(find('terr')).toEqual(['terrain']);
  });

  it('ignores accents typed or not', () => {
    expect(find('reglages')).toEqual(['reglages']);
    expect(find('réglages')).toEqual(['reglages']);
  });

  it('forgives one wrong letter in a longer word', () => {
    expect(find('langauge')).toEqual(['language']);
    expect(find('altitide')).toContain('altitude');
  });

  it('does not forgive a typo in a short word', () => {
    expect(find('zoon')).toEqual([]);
  });

  it('honours the limit', () => {
    expect(find('a', 1)).toHaveLength(1);
  });
});

describe('ranking', () => {
  const ranked = prepareDocuments(
    ['Units of the flight strip', 'Units', 'Map units'].map((title) => ({
      item: title,
      fields: [{ text: title, weight: 1 }],
    }))
  );

  it('puts the exact title first, then the shorter one', () => {
    expect(searchDocuments(ranked, 'units', 10)).toEqual([
      'Units',
      'Units of the flight strip',
      'Map units',
    ]);
  });
});

describe('matchRanges', () => {
  const marked = (text: string, query: string) =>
    matchRanges(text, query).map(([start, end]) => text.slice(start, end));

  it('marks each word of the query', () => {
    expect(marked('Interface zoom', 'zoom inter')).toEqual(['Inter', 'zoom']);
  });

  it('prefers the start of a word', () => {
    expect(marked('Altitude cues at altitude', 'alt')).toEqual(['Alt']);
    expect(marked('Final altitude', 'al')).toEqual(['al']);
    expect(matchRanges('Final altitude', 'al')).toEqual([[6, 8]]);
  });

  it('marks the accented letters it matched', () => {
    expect(marked('Réglages du vol', 'regl')).toEqual(['Régl']);
  });

  it('joins words that touch', () => {
    expect(marked('Altitude', 'alt altitude')).toEqual(['Altitude']);
  });

  it('marks nothing for an empty query or a typo', () => {
    expect(matchRanges('Language', '')).toEqual([]);
    expect(matchRanges('Language', 'langauge')).toEqual([]);
  });
});
