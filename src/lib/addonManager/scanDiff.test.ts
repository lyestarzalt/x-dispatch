import { describe, expect, it } from 'vitest';
import { firstNames, scanDiff, scanDiffLines } from './scanDiff';

describe('scanDiff', () => {
  it('names what is new and what is gone', () => {
    expect(scanDiff(['A', 'B', 'C'], ['B', 'C', 'D', 'E'])).toEqual({
      added: ['D', 'E'],
      removed: ['A'],
    });
  });

  it('is empty when the same names come back in another order', () => {
    expect(scanDiff(['A', 'B'], ['B', 'A'])).toEqual({ added: [], removed: [] });
  });
});

describe('firstNames', () => {
  it('shows the first three and counts the rest', () => {
    expect(firstNames(['A', 'B', 'C', 'D', 'E'])).toEqual({ shown: 'A, B, C', more: 2 });
    expect(firstNames(['A'])).toEqual({ shown: 'A', more: 0 });
  });
});

describe('scanDiffLines', () => {
  it('names what is new and what is gone, and counts what it leaves out', () => {
    expect(scanDiffLines({ added: ['A', 'B', 'C', 'D'], removed: ['Z'] })).toEqual([
      { key: 'addedMore', names: 'A, B, C', count: 1 },
      { key: 'removed', names: 'Z', count: 0 },
    ]);
  });

  it('is empty when nothing changed', () => {
    expect(scanDiffLines({ added: [], removed: [] })).toEqual([]);
  });
});
