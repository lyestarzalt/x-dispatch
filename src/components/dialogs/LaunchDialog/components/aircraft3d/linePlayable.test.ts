import { describe, expect, it } from 'vitest';
import { linePlayable } from './tourScripts';

describe('linePlayable', () => {
  it('keeps a line whose length is known, though it was never told it may play', () => {
    expect(linePlayable({ readyState: 1, duration: 6.4, error: null })).toBe(true);
    expect(linePlayable({ readyState: 4, duration: 6.4, error: null })).toBe(true);
  });

  it('leaves out a line that has not arrived or could not be read', () => {
    expect(linePlayable({ readyState: 0, duration: NaN, error: null })).toBe(false);
    expect(linePlayable({ readyState: 1, duration: Infinity, error: null })).toBe(false);
    expect(linePlayable({ readyState: 1, duration: 6.4, error: {} as MediaError })).toBe(false);
  });
});
