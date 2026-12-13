import type { LandingRating } from '@/types/flightRecorder';
import type { FeetPerMinute } from '@/types/units';

export interface RatingBand {
  rating: LandingRating;
  /** Descent rate the band starts and ends at, fpm as positive numbers. */
  from: number;
  to: number;
}

/** Same thresholds as `landingRating`, laid out from gentle to severe. */
export const RATING_BANDS: RatingBand[] = [
  { rating: 'butter', from: 0, to: 125 },
  { rating: 'great', from: 125, to: 250 },
  { rating: 'acceptable', from: 250, to: 350 },
  { rating: 'hard', from: 350, to: 600 },
  { rating: 'severe', from: 600, to: 750 },
];

export const RATING_SCALE_MAX = RATING_BANDS[RATING_BANDS.length - 1]!.to;

/** Where a touchdown rate sits along the scale, 0 (no descent) to 1 (the scale's end). */
export function ratingScalePosition(touchdownRateFpm: FeetPerMinute): number {
  return Math.min(RATING_SCALE_MAX, Math.max(0, -touchdownRateFpm)) / RATING_SCALE_MAX;
}
