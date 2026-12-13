import { describe, expect, it } from 'vitest';
import { landingRating } from '@/types/flightRecorder';
import { RATING_BANDS, ratingScalePosition } from './ratingBands';

describe('rating bands', () => {
  it('agree with landingRating at each band edge', () => {
    for (const band of RATING_BANDS) {
      expect(landingRating(-(band.from + 1))).toBe(band.rating);
      expect(landingRating(-band.to)).toBe(band.rating === 'severe' ? 'severe' : band.rating);
    }
  });

  it('place a rate along the scale and stop at its ends', () => {
    expect(ratingScalePosition(0)).toBe(0);
    expect(ratingScalePosition(-375)).toBe(0.5);
    expect(ratingScalePosition(-2000)).toBe(1);
    expect(ratingScalePosition(50)).toBe(0);
  });
});
