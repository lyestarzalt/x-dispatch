import { useTranslation } from 'react-i18next';
import { RATING_TEXT_CLASS } from '@/lib/flightRecorder/format';
import { clamp } from '@/lib/utils/math';
import type { LandingRating } from '@/types/flightRecorder';
import type { Meters } from '@/types/units';

export interface TouchdownDot {
  key: string;
  /** Along the runway from the landing threshold. */
  pastM: Meters;
  /** Off the centreline, positive to the right of the landing direction. */
  offsetM: Meters;
  rating: LandingRating;
}

interface RunwayTouchdownProps {
  dots: TouchdownDot[];
  /** Drawn width in px. */
  width: number;
  /** How much of the runway is drawn, from the threshold. */
  lengthM: Meters;
  widthM?: Meters;
  /** Runway end painted after the threshold bars, e.g. "27L". */
  name?: string;
  /** Sideways scale against the lengthwise one, so an offset of a metre or two shows. */
  lateral?: number;
  /** The pavement is never drawn taller than this, in px; the sideways scale gives way. */
  maxPavedHeight?: number;
  dotRadius?: number;
}

const STRIPES = 8;
const PAINT = 'fill-foreground/40';

/** The landing end of a runway seen from above, with touchdown points on it. */
export function RunwayTouchdown({
  dots,
  width,
  lengthM,
  widthM = 45,
  name,
  lateral = 3,
  maxPavedHeight = 72,
  dotRadius = 3.6,
}: RunwayTouchdownProps) {
  const { t } = useTranslation();
  if (width < 120) return null;

  const sx = (width - 2) / lengthM;
  const sy = Math.min(sx * lateral, maxPavedHeight / widthM);
  const paved = widthM * sy;
  const pad = 5 * sy;
  const height = paved + pad * 2;
  const x = (m: number) => 1 + m * sx;
  const y = (m: number) => pad + paved / 2 + m * sy;

  const half = widthM / 2 - 3;
  const gap = (half * 2) / STRIPES;
  const thresholdBars = Array.from(
    { length: STRIPES },
    (_, i) => -half + gap * i + gap * 0.2
  ).filter((offset) => Math.abs(offset + gap * 0.3) >= 1.5);
  const centreDashes: number[] = [];
  for (let m = 95; m < lengthM; m += 60) centreDashes.push(m);
  const ticks: number[] = [];
  for (let m = 0; m <= lengthM; m += 300) ticks.push(m);
  const nameSize = Math.min(13, paved * 0.32);

  return (
    <svg width={width} height={height + 16} viewBox={`0 0 ${width} ${height + 16}`} aria-hidden>
      <rect x={1} y={pad} width={width - 2} height={paved} className="fill-muted" />
      {thresholdBars.map((offset) => (
        <rect
          key={offset}
          x={x(6)}
          y={y(offset)}
          width={30 * sx}
          height={gap * 0.6 * sy}
          className={PAINT}
        />
      ))}
      {name && (
        <text
          x={x(64)}
          y={y(0) + nameSize * 0.35}
          textAnchor="middle"
          transform={`rotate(90 ${x(64)} ${y(0)})`}
          className={`${PAINT} font-mono font-bold`}
          style={{ fontSize: nameSize }}
        >
          {name}
        </text>
      )}
      {centreDashes.map((m) => (
        <rect key={m} x={x(m)} y={y(-0.45)} width={30 * sx} height={0.9 * sy} className={PAINT} />
      ))}
      {[-1, 1].map((side) => (
        <g key={side} className={PAINT}>
          <rect x={x(400)} y={y(side * 9 - 3)} width={50 * sx} height={6 * sy} />
          {[150, 300, 600, 750, 900]
            .filter((m) => m < lengthM)
            .map((m) => (
              <rect key={m} x={x(m)} y={y(side * 9 - 1)} width={22 * sx} height={2 * sy} />
            ))}
        </g>
      ))}
      {ticks.map((m) => (
        <g key={m}>
          <line
            x1={x(m)}
            x2={x(m)}
            y1={pad + paved}
            y2={pad + paved + 5}
            className="stroke-muted-foreground"
          />
          <text
            x={x(m)}
            y={height + 12}
            textAnchor={m === 0 ? 'start' : m >= lengthM ? 'end' : 'middle'}
            className="fill-muted-foreground text-2xs font-mono"
          >
            {m === 0 ? t('logbook.threshold') : `${m} ${t('units.m')}`}
          </text>
        </g>
      ))}
      {dots.map((dot) => (
        <circle
          key={dot.key}
          cx={x(clamp(dot.pastM, 0, lengthM))}
          cy={y(clamp(dot.offsetM, -widthM / 2 - 12, widthM / 2 + 12))}
          r={dotRadius}
          fill="currentColor"
          fillOpacity={0.92}
          strokeWidth={1}
          className={`${RATING_TEXT_CLASS[dot.rating]} stroke-background`}
        />
      ))}
    </svg>
  );
}
