import { describe, expect, it } from 'vitest';
import { MOVING_PIXEL_BUDGET, PIXEL_BUDGET, pictureRatioFor, pixelRatioFor } from './pixelBudget';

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

describe('pixelRatioFor while the camera moves', () => {
  // A 5K Mac, the preview full screen in high detail: 14 million pixels a frame at rest.
  it('draws a full-screen high-detail view at a fraction of its pixels', () => {
    const rest = pixelRatioFor(2560, 1440, 2, true);
    const moving = pixelRatioFor(2560, 1440, 2, true, true);
    expect(2560 * 1440 * rest * rest).toBeGreaterThan(14_000_000);
    expect(2560 * 1440 * moving * moving).toBeLessThanOrEqual(MOVING_PIXEL_BUDGET * 1.5);
  });

  it('keeps every moving frame inside the moving budget down to half a pixel per CSS pixel', () => {
    for (const [w, h, screen] of [
      [1290, 939, 1.6],
      [1920, 1080, 2],
      [800, 600, 1],
    ] as const) {
      const ratio = pixelRatioFor(w, h, screen, false, true);
      expect(w * h * ratio * ratio).toBeLessThanOrEqual(MOVING_PIXEL_BUDGET + 1);
      expect(ratio).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('never draws more pixels moving than at rest', () => {
    for (const [w, h, screen, high] of [
      [600, 400, 2, false],
      [600, 400, 2, true],
      [3840, 2160, 1, false],
      [5000, 3000, 2, true],
      [1, 1, 1, false],
    ] as const) {
      expect(pixelRatioFor(w, h, screen, high, true)).toBeLessThanOrEqual(
        pixelRatioFor(w, h, screen, high)
      );
    }
  });

  it('leaves a small preview as sharp as it is at rest', () => {
    expect(pixelRatioFor(600, 400, 1.25, false, true)).toBe(1.25);
  });

  it('stops at half a pixel per CSS pixel however large the view', () => {
    expect(pixelRatioFor(7680, 4320, 2, true, true)).toBe(0.5);
  });
});

describe('pictureRatioFor', () => {
  it('draws a saved picture at the size asked for on its long side', () => {
    expect(pictureRatioFor(1280, 720, 'full') * 1280).toBe(3840);
    expect(pictureRatioFor(600, 1200, 'full') * 1200).toBe(3840);
    expect(pictureRatioFor(1280, 720, 'large') * 1280).toBe(2560);
    expect(pictureRatioFor(1280, 720, 'medium') * 1280).toBe(1920);
  });

  it('neither shrinks a large preview nor blows a small one up past four times', () => {
    expect(pictureRatioFor(5120, 1440, 'full')).toBe(1);
    expect(pictureRatioFor(400, 300, 'full')).toBe(4);
  });
});
