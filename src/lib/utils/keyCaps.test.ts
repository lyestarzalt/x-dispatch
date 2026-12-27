import { describe, expect, it } from 'vitest';
import { keyCap } from './keyCaps';

const french = new Map([
  ['KeyW', 'z'],
  ['KeyA', 'q'],
  ['KeyZ', 'w'],
  ['KeyX', 'x'],
]);

describe('keyCap', () => {
  it('gives the letter the layout prints on that key', () => {
    expect(keyCap('KeyW', french)).toBe('Z');
    expect(keyCap('KeyA', french)).toBe('Q');
    expect(keyCap('KeyZ', french)).toBe('W');
  });

  it('falls back to the US letter without a layout or for a key it does not list', () => {
    expect(keyCap('KeyW', null)).toBe('W');
    expect(keyCap('KeyF', french)).toBe('F');
    expect(keyCap('Digit1', null)).toBe('1');
  });

  it('ignores a key the layout leaves blank', () => {
    expect(keyCap('KeyC', new Map([['KeyC', ' ']]))).toBe('C');
  });
});
