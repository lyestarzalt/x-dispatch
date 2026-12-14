import { describe, expect, it } from 'vitest';
import { PIXEL_BUDGET, pixelRatioFor } from './pixelBudget';

describe('pixelRatioFor', () => {
  it('keeps a large preview on a dense screen inside the budget', () => {
    const ratio = pixelRatioFor(1290, 939, 1.6);
    expect(ratio).toBeLessThan(1.6);
    expect(1290 * 939 * ratio * ratio).toBeLessThanOrEqual(PIXEL_BUDGET + 1);
  });

  it('draws a small preview at the screen ratio, up to 1.5', () => {
    expect(pixelRatioFor(600, 400, 1.25)).toBe(1.25);
    expect(pixelRatioFor(600, 400, 2)).toBe(1.5);
  });

  it('draws at the screen ratio in high detail, whatever the size, up to 2', () => {
    expect(pixelRatioFor(2560, 1440, 2, true)).toBe(2);
    expect(pixelRatioFor(2560, 1440, 3, true)).toBe(2);
    expect(pixelRatioFor(600, 400, 0.8, true)).toBe(1);
  });

  it('never goes below one pixel per CSS pixel', () => {
    expect(pixelRatioFor(2560, 1440, 2)).toBe(1);
    expect(pixelRatioFor(0, 0, 1)).toBe(1);
  });
});
