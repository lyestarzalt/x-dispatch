import { useTranslation } from 'react-i18next';
import { RATING_TEXT_CLASS } from '@/lib/flightRecorder/format';
import { RATING_BANDS, RATING_SCALE_MAX } from '@/lib/flightRecorder/ratingBands';
import type { LandingRating } from '@/types/flightRecorder';
import type { FeetPerMinute } from '@/types/units';

export interface RatePoint {
  key: string;
  touchdownRateFpm: FeetPerMinute;
  rating: LandingRating;
  /** Shown on hover. */
  title: string;
}

interface RateHistoryProps {
  /** Oldest first. */
  points: RatePoint[];
  /** Drawn width in px. */
  width: number;
}

const HEIGHT = 108;
const PAD_RIGHT = 132;
const PAD_Y = 8;

/** Every touchdown rate in order, against the rating bands. */
export function RateHistory({ points, width }: RateHistoryProps) {
  const { t } = useTranslation();
  if (width < 260 || points.length === 0) return null;

  const plot = width - PAD_RIGHT;
  const y = (fpm: number) =>
    PAD_Y +
    (Math.min(RATING_SCALE_MAX, Math.max(0, -fpm)) / RATING_SCALE_MAX) * (HEIGHT - PAD_Y * 2);
  const x = (i: number) => 6 + (points.length < 2 ? 0 : (i / (points.length - 1)) * (plot - 12));

  return (
    <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}>
      {RATING_BANDS.map((band) => (
        <g key={band.rating}>
          <line x1={0} x2={plot} y1={y(-band.from)} y2={y(-band.from)} className="stroke-border" />
          <text
            x={plot + 8}
            y={y(-band.from) + 12}
            fill="currentColor"
            className={`${RATING_TEXT_CLASS[band.rating]} text-2xs`}
          >
            {t(`landing.rating.${band.rating}`)}
          </text>
        </g>
      ))}
      {points.map((point, i) => (
        <circle
          key={point.key}
          cx={x(i)}
          cy={y(point.touchdownRateFpm)}
          r={3.2}
          fill="currentColor"
          className={RATING_TEXT_CLASS[point.rating]}
        >
          <title>{point.title}</title>
        </circle>
      ))}
    </svg>
  );
}
