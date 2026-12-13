import { useTranslation } from 'react-i18next';
import { PlaneTakeoff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { parseClockTime } from '@/lib/flightplan/departureTime';
import { formatClock } from '@/lib/utils/clock';
import type { Milliseconds } from '@/types/units';
import { TimeInput } from './TimeInput';
import type { PlanTakeoff } from './hooks/usePlanTakeoff';

const DAY_MS = 86_400_000;

/**
 * When the plan takes off and lands, in UTC: the takeoff is typed here, the landing follows
 * from the plan's time. `landingMs` is null until the plan has one.
 */
export function TakeoffRow({
  takeoff,
  landingMs,
  arrivalZone,
  readOnly,
}: {
  takeoff: PlanTakeoff;
  landingMs: Milliseconds | null;
  arrivalZone: string;
  /** The compact read-out: the times without the field. */
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const { takeoffMs, nowMs, departureZone } = takeoff;
  const utc = (ms: Milliseconds) => formatClock(ms, 'zulu').slice(0, 5);
  const local = (ms: Milliseconds, zone: string) => formatClock(ms, 'local', zone).slice(0, 5);
  const utcDay = (ms: Milliseconds) => Math.floor(ms / DAY_MS);
  const tomorrow = utcDay(takeoffMs) > utcDay(nowMs);

  const onTyped = (text: string) => {
    const clock = parseClockTime(text);
    if (clock) takeoff.setClock('UTC', clock.hours, clock.minutes);
  };

  return (
    <div className="flex min-w-0 items-center gap-2 text-xs">
      <PlaneTakeoff className="text-muted-foreground h-4 w-4 shrink-0" />
      <span className="text-muted-foreground min-w-0 truncate">
        {t('planBuilder.takeoff.label')}
      </span>
      {readOnly ? (
        <span className="text-foreground shrink-0 font-mono tabular-nums">{utc(takeoffMs)}</span>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="shrink-0">
              <TimeInput
                value={utc(takeoffMs)}
                onCommit={onTyped}
                aria-label={t('planBuilder.takeoff.hint')}
              />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {t('planBuilder.takeoff.hint')}
            <br />
            {t('planBuilder.takeoff.local', { time: local(takeoffMs, departureZone) })}
          </TooltipContent>
        </Tooltip>
      )}
      <span className="text-muted-foreground shrink-0 font-mono">
        {t('planBuilder.takeoff.utc')}
      </span>
      {tomorrow && (
        <span className="text-muted-foreground min-w-0 truncate">
          {t('planBuilder.light.tomorrow')}
        </span>
      )}
      {takeoffMs !== nowMs && !readOnly && (
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0"
          onClick={() => takeoff.setTakeoff(nowMs)}
        >
          {t('planBuilder.light.now')}
        </Button>
      )}
      {landingMs !== null && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="ml-auto flex min-w-0 shrink items-baseline gap-1.5">
              <span className="text-muted-foreground min-w-0 truncate">
                {t('planBuilder.takeoff.landing')}
              </span>
              <span className="text-foreground shrink-0 font-mono tabular-nums">
                {utc(landingMs)}
              </span>
              <span className="text-muted-foreground shrink-0 font-mono">
                {t('planBuilder.takeoff.utc')}
              </span>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {t('planBuilder.takeoff.local', { time: local(landingMs, arrivalZone) })}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
