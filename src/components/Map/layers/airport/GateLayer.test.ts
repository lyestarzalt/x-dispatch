import { describe, expect, it } from 'vitest';
import { gateSearchPaint } from './GateLayer';

const SELECTED = ['boolean', ['feature-state', 'selected'], false];
const COVERED = ['boolean', ['feature-state', 'covered'], false];
/** What an opacity is for a gate no building hides. */
const uncovered = (opacity: unknown): unknown => (opacity as unknown[])[5];

describe('gateSearchPaint', () => {
  it('draws nothing of a gate behind a building, unless it is the selected one', () => {
    const paint = gateSearchPaint(undefined);
    for (const opacity of [
      paint.ring['circle-opacity'],
      paint.ring['circle-stroke-opacity'],
      paint.icon['icon-opacity'],
      paint.label['text-opacity'],
    ]) {
      expect((opacity as unknown[]).slice(0, 2)).toEqual(['case', SELECTED]);
      expect((opacity as unknown[]).slice(3, 5)).toEqual([COVERED, 0]);
      expect((opacity as unknown[])[2]).toEqual(uncovered(opacity));
    }
  });

  it('leaves every gate at full strength while there is no search', () => {
    const paint = gateSearchPaint(undefined);
    expect(uncovered(paint.icon['icon-opacity'])).toBe(1);
    expect(paint.icon['icon-color']).toBe('#ffffff');
    expect(uncovered(paint.label['text-opacity'])).toBe(1);
    expect(uncovered(paint.ring['circle-stroke-opacity'])).toBe(1);
    expect(JSON.stringify(paint.ring)).not.toContain('"in"');
  });

  it('fades the gates a search leaves out and keeps the matches', () => {
    const paint = gateSearchPaint([2, 5]);
    const match = ['in', ['id'], ['literal', [2, 5]]];
    expect(uncovered(paint.icon['icon-opacity'])).toEqual([
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      1,
      ['==', ['get', 'locationType'], 'helipad'],
      1,
      match,
      1,
      0.1,
    ]);
    // A match is a larger white disc with a dark aircraft; the rest lose their names.
    expect(paint.ring['circle-color']).toEqual(expect.arrayContaining([match, '#ffffff']));
    expect(paint.icon['icon-color']).toEqual(expect.arrayContaining([match, '#0f172a']));
    expect(paint.ring['circle-stroke-width']).toEqual(expect.arrayContaining([match, 3]));
    expect(JSON.stringify(paint.ring['circle-radius'])).toContain(JSON.stringify(match));
    expect((uncovered(paint.label['text-opacity']) as unknown[]).at(-1)).toBe(0);
  });

  it('fades every gate when the search matches none', () => {
    const paint = gateSearchPaint([]);
    expect(uncovered(paint.label['text-opacity'])).toContainEqual(['in', ['id'], ['literal', []]]);
  });
});
