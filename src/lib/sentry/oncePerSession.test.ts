import { describe, expect, it } from 'vitest';
import { createOncePerSession } from './oncePerSession';

describe('createOncePerSession', () => {
  it('is true for the first sight of a key only', () => {
    const first = createOncePerSession();
    expect(first('GPU/crashed')).toBe(true);
    expect(first('GPU/crashed')).toBe(false);
    expect(first('Utility/crashed')).toBe(true);
  });

  it('keeps each session apart', () => {
    const first = createOncePerSession();
    first('GPU/crashed');
    expect(createOncePerSession()('GPU/crashed')).toBe(true);
  });
});
