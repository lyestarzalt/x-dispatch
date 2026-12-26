import { useUnits } from '@/hooks/useUnits';
import { type ProfilePoint, tickStep } from '@/lib/flightRecorder/logbookGeo';

interface AltitudeProfileProps {
  profile: ProfilePoint[];
  /** Drawn width in px. */
  width: number;
}

const HEIGHT = 96;
const PAD_LEFT = 64;
const PAD_RIGHT = 4;
const PAD_TOP = 6;
const PAD_BOTTOM = 16;

/** Altitude against distance flown for one flight. */
export function AltitudeProfile({ profile, width }: AltitudeProfileProps) {
  const units = useUnits();
  const total = profile[profile.length - 1]?.distanceNm ?? 0;
  if (width < 200 || profile.length < 3 || total <= 0) return null;

  const highest = Math.max(1000, ...profile.map((p) => p.altitudeFt));
  const top = Math.ceil(highest / 1000) * 1000;
  const x = (nm: number) => PAD_LEFT + (nm / total) * (width - PAD_LEFT - PAD_RIGHT);
  const y = (ft: number) => PAD_TOP + (1 - ft / top) * (HEIGHT - PAD_BOTTOM - PAD_TOP);
  const line = profile
    .map((p, i) => `${i ? 'L' : 'M'}${x(p.distanceNm).toFixed(1)},${y(p.altitudeFt).toFixed(1)}`)
    .join('');

  // Ticks at round figures in the pilot's own distance unit.
  const perNm = units.distanceF(1);
  const step = tickStep(total * perNm);
  const distanceTicks: number[] = [];
  for (let shown = step; shown < total * perNm * 0.97; shown += step) {
    distanceTicks.push(shown / perNm);
  }

  return (
    <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden>
      {[0, top / 2, top].map((ft) => (
        <g key={ft}>
          <line
            x1={PAD_LEFT}
            x2={width - PAD_RIGHT}
            y1={y(ft)}
            y2={y(ft)}
            className="stroke-border"
          />
          <text
            x={PAD_LEFT - 8}
            y={y(ft) + 3.5}
            textAnchor="end"
            className="fill-muted-foreground text-2xs font-mono"
          >
            {units.altitude(ft)}
          </text>
        </g>
      ))}
      <path
        d={`${line}L${x(total).toFixed(1)},${y(0)}L${PAD_LEFT},${y(0)}Z`}
        fill="currentColor"
        fillOpacity={0.12}
        className="text-cat-sky"
      />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} className="text-cat-sky" />
      {distanceTicks.map((nm) => (
        <text
          key={nm}
          x={x(nm)}
          y={HEIGHT - 3}
          textAnchor="middle"
          className="fill-muted-foreground text-2xs font-mono"
        >
          {units.distance(nm, 0)}
        </text>
      ))}
    </svg>
  );
}
