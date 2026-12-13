import { RATING_BG_CLASS } from '@/lib/flightRecorder/format';
import {
  RATING_BANDS,
  RATING_SCALE_MAX,
  ratingScalePosition,
} from '@/lib/flightRecorder/ratingBands';
import { cn } from '@/lib/utils/helpers';
import type { LandingRating } from '@/types/flightRecorder';
import type { FeetPerMinute } from '@/types/units';

interface RateScaleProps {
  touchdownRateFpm: FeetPerMinute;
  rating: LandingRating;
  /** Hides the threshold labels under the bar. */
  compact?: boolean;
  className?: string;
}

/** Touchdown rate against the rating bands, so the number has a visual context. */
export function RateScale({ touchdownRateFpm, rating, compact, className }: RateScaleProps) {
  const marker = ratingScalePosition(touchdownRateFpm) * 100;
  return (
    <div className={cn('w-full', className)} aria-hidden>
      <div className="relative">
        <div className="flex h-1.5 gap-px overflow-hidden rounded-full">
          {RATING_BANDS.map((band) => (
            <div
              key={band.rating}
              className={cn(
                RATING_BG_CLASS[band.rating],
                band.rating === rating ? 'opacity-90' : 'opacity-25'
              )}
              style={{ width: `${((band.to - band.from) / RATING_SCALE_MAX) * 100}%` }}
            />
          ))}
        </div>
        <div
          className="bg-foreground absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full shadow-[0_0_0_2px_hsl(var(--card))]"
          style={{ left: `${marker}%` }}
        />
      </div>
      {!compact && (
        <div className="text-muted-foreground text-2xs relative mt-1 h-3 font-mono">
          {RATING_BANDS.slice(0, -1).map((band) => (
            <span
              key={band.rating}
              className="absolute -translate-x-1/2"
              style={{ left: `${(band.to / RATING_SCALE_MAX) * 100}%` }}
            >
              {-band.to}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
