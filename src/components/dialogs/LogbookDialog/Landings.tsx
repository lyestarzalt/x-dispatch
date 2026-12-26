import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useUnits } from '@/hooks/useUnits';
import { RATING_TEXT_CLASS, formatDuration } from '@/lib/flightRecorder/format';
import { cn } from '@/lib/utils/helpers';
import type { FlightSummary, LandingReport, LandingRunway } from '@/types/flightRecorder';
import { RateHistory } from './RateHistory';
import { RunwayTouchdown } from './RunwayTouchdown';

interface LandingsProps {
  flights: FlightSummary[];
  onShowFlight: (flightId: string) => void;
}

type Landed = FlightSummary & { landing: LandingReport & { runway: LandingRunway } };

const ALL = 'all';
/** The stretch of runway the touchdown points are drawn on. */
const SHOWN_M = 1200;

/** Every touchdown on an identified runway: where, how hard, and the best of them. */
export function Landings({ flights, onShowFlight }: LandingsProps) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const [type, setType] = useState(ALL);
  const [drawingRef, drawingWidth] = useElementWidth<HTMLDivElement>();

  const every = flights.filter(
    (f): f is Landed => f.status === 'complete' && f.landing?.runway != null
  );
  if (every.length === 0) {
    return <p className="text-muted-foreground p-6 text-sm">{t('logbook.landingsTab.empty')}</p>;
  }

  const types = [...new Set(every.map((f) => f.aircraft.icao).filter((x): x is string => !!x))];
  const shown = type === ALL ? every : every.filter((f) => f.aircraft.icao === type);
  const oldestFirst = [...shown].sort((a, b) => a.startedAt - b.startedAt);
  const day = (ms: number) =>
    new Date(ms).toLocaleDateString(i18n.language, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const best = (compare: (a: Landed, b: Landed) => number) => [...shown].sort(compare)[0];
  const softest = best((a, b) => b.landing.touchdownRateFpm - a.landing.touchdownRateFpm);
  const centred = best(
    (a, b) =>
      Math.abs(a.landing.runway.centerlineOffsetM) - Math.abs(b.landing.runway.centerlineOffsetM)
  );
  const shortest = best((a, b) => a.landing.runway.runwayLengthM - b.landing.runway.runwayLengthM);
  const longest = best((a, b) => b.airTimeSec - a.airTimeSec);
  const records: Array<{ label: string; flight: Landed | undefined; value: string }> = [
    {
      label: t('logbook.totals.bestTouchdown'),
      flight: softest,
      value: softest ? units.verticalSpeed(softest.landing.touchdownRateFpm) : '',
    },
    {
      label: t('landing.centerlineLabel'),
      flight: centred,
      value: centred
        ? `${Math.abs(centred.landing.runway.centerlineOffsetM).toFixed(1)} ${t('units.m')}`
        : '',
    },
    {
      label: t('logbook.landingsTab.shortestRunway'),
      flight: shortest,
      value: shortest
        ? `${Math.round(shortest.landing.runway.runwayLengthM).toLocaleString(i18n.language)} ${t('units.m')}`
        : '',
    },
    {
      label: t('logbook.landingsTab.longestFlight'),
      flight: longest,
      value: longest ? formatDuration(longest.airTimeSec) : '',
    },
  ];

  return (
    <div className="flex h-full min-h-0">
      <ScrollArea className="min-w-0 flex-1">
        <div className="space-y-4 py-3.5 pr-6 pl-5">
          <div className="flex items-center gap-4">
            <span className="text-sm">{t('logbook.landingsTab.points')}</span>
            <span className="text-muted-foreground font-mono text-sm">{shown.length}</span>
            {types.length > 1 && (
              <ToggleGroup
                type="single"
                size="xs"
                value={type}
                onValueChange={(value) => value && setType(value)}
                className="ml-auto"
              >
                <ToggleGroupItem value={ALL}>
                  {t('logbook.landingsTab.allAircraft')}
                </ToggleGroupItem>
                {types.map((icao) => (
                  <ToggleGroupItem key={icao} value={icao} className="font-mono">
                    {icao}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          </div>
          <div ref={drawingRef} className="min-w-0 space-y-4">
            <RunwayTouchdown
              width={drawingWidth}
              lengthM={SHOWN_M}
              dots={oldestFirst.map((f) => ({
                key: f.id,
                pastM: f.landing.runway.distancePastThresholdM,
                offsetM: f.landing.runway.centerlineOffsetM,
                rating: f.landing.rating,
              }))}
            />
            <div className="flex items-baseline gap-4">
              <span className="text-sm">{t('landing.touchdownRate')}</span>
              {oldestFirst.length > 1 && (
                <span className="text-muted-foreground font-mono text-xs">
                  {t('logbook.fromTo', {
                    from: day(oldestFirst[0]!.startedAt),
                    to: day(oldestFirst[oldestFirst.length - 1]!.startedAt),
                  })}
                </span>
              )}
            </div>
            <RateHistory
              width={drawingWidth}
              points={oldestFirst.map((f) => ({
                key: f.id,
                touchdownRateFpm: f.landing.touchdownRateFpm,
                rating: f.landing.rating,
                title: `${units.verticalSpeed(f.landing.touchdownRateFpm)}, ${f.landing.runway.icao} ${day(f.startedAt)}`,
              }))}
            />
          </div>
        </div>
      </ScrollArea>

      <div className="border-border/50 w-[400px] shrink-0 border-l py-3.5 pr-5 pl-6">
        <p className="mb-2 text-sm">{t('logbook.landingsTab.records')}</p>
        <div className="space-y-0.5">
          {records.map(
            ({ label, flight, value }) =>
              flight && (
                <button
                  key={label}
                  type="button"
                  onClick={() => onShowFlight(flight.id)}
                  className="hover:bg-secondary -mx-2 flex w-[calc(100%+1rem)] gap-3 rounded-sm px-2 py-1.5 text-left"
                >
                  <span className="text-muted-foreground w-36 shrink-0 truncate text-sm">
                    {label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block font-mono text-sm',
                        label === records[0]!.label && RATING_TEXT_CLASS[flight.landing.rating]
                      )}
                    >
                      {value}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {[
                        t('landing.runway', {
                          icao: flight.landing.runway.icao,
                          runway: flight.landing.runway.runway,
                        }),
                        flight.aircraft.icao,
                        day(flight.startedAt),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  </span>
                </button>
              )
          )}
        </div>
      </div>
    </div>
  );
}
