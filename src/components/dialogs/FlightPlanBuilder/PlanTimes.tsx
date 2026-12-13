import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { parseClockTime } from '@/lib/flightplan/departureTime';
import { formatClock } from '@/lib/utils/clock';
import type { Milliseconds } from '@/types/units';
import { TimeInput } from './TimeInput';
import type { PlanTakeoff } from './hooks/usePlanTakeoff';

const DAY_MS = 86_400_000;

const utc = (ms: Milliseconds) => formatClock(ms, 'zulu').slice(0, 5);
const local = (ms: Milliseconds, zone: string) => formatClock(ms, 'local', zone).slice(0, 5);

/**
 * When the plan takes off, in UTC, under the departure airport: typed here, with the airport's
 * local time in the tooltip. `readOnly` is the compact read-out, the time without the field.
 */
export function TakeoffTime({ takeoff, readOnly }: { takeoff: PlanTakeoff; readOnly: boolean }) {
  const { t } = useTranslation();
  const { takeoffMs, nowMs, departureZone } = takeoff;
  const utcDay = (ms: Milliseconds) => Math.floor(ms / DAY_MS);
  const tomorrow = utcDay(takeoffMs) > utcDay(nowMs);

  const onTyped = (text: string) => {
    const clock = parseClockTime(text);
    if (clock) takeoff.setClock('UTC', clock.hours, clock.minutes);
  };

  return (
    <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs">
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
                className="h-6 w-14 px-1.5"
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
          className="h-6 shrink-0 px-1.5"
          onClick={() => takeoff.setTakeoff(nowMs)}
        >
          {t('planBuilder.light.now')}
        </Button>
      )}
    </div>
  );
}

/** When the plan lands, in UTC, under the arrival airport; its local time is in the tooltip. */
export function LandingTime({ landingMs, zone }: { landingMs: Milliseconds; zone: string }) {
  const { t } = useTranslation();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="mt-1 flex h-6 min-w-0 items-center justify-end gap-1.5 text-xs">
          <span className="text-muted-foreground min-w-0 truncate">
            {t('planBuilder.takeoff.landing')}
          </span>
          <span className="text-foreground shrink-0 font-mono tabular-nums">{utc(landingMs)}</span>
          <span className="text-muted-foreground shrink-0 font-mono">
            {t('planBuilder.takeoff.utc')}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent>
        {t('planBuilder.takeoff.local', { time: local(landingMs, zone) })}
      </TooltipContent>
    </Tooltip>
  );
}
