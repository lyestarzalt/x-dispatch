import { distanceFeet } from '@/lib/utils/geomath';
import type { CifpRunwayEnd } from '@/types/navigation';
import type { Feet } from '@/types/units';

/** Thresholds closer than this are not two ends of one runway. */
const MIN_RUNWAY_LENGTH_FT: Feet = 300;

export interface RunwaySlope {
  /** Uphill positive. */
  percent: number;
  /** True for a gradient the navigation data publishes, false for one worked out here. */
  published: boolean;
}

/**
 * A runway's slope seen from one end: the published gradient of that end, or of the other end
 * turned round, or else the rise between the two thresholds over the distance between them.
 * Null when the navigation data does not have both ends.
 */
export function runwaySlope(
  end: CifpRunwayEnd | undefined,
  opposite: CifpRunwayEnd | undefined
): RunwaySlope | null {
  if (end && end.gradientPercent !== null) return { percent: end.gradientPercent, published: true };
  if (opposite && opposite.gradientPercent !== null) {
    return { percent: -opposite.gradientPercent, published: true };
  }
  if (!end || !opposite) return null;
  const lengthFt = distanceFeet(end.latitude, end.longitude, opposite.latitude, opposite.longitude);
  if (lengthFt < MIN_RUNWAY_LENGTH_FT) return null;
  const riseFt = opposite.thresholdElevationFt - end.thresholdElevationFt;
  return { percent: (riseFt / lengthFt) * 100, published: false };
}

/** A slope as the pilot reads it: one decimal, signed, `0.0` for level (`+0.2`, `-1.6`). */
export function formatSlopePercent(slopePercent: number): string {
  const rounded = Math.round(slopePercent * 10) / 10;
  if (rounded === 0) return '0.0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}
