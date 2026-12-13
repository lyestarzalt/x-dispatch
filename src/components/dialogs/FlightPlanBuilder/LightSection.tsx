import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { PlanEndpoint } from '@/lib/flightplan/builder/types';
import { parseClockTime, timeZoneAt } from '@/lib/flightplan/departureTime';
import {
  LIGHT_GOALS,
  type LightGoal,
  type LightPhase,
  type RoutePoint,
  phaseAt,
  routePointAt,
  sampleRoute,
  solveTakeoff,
} from '@/lib/solar/phase';
import { cn } from '@/lib/utils/helpers';
import { useSolarStore } from '@/stores/solarStore';
import { TimeInput } from './TimeInput';
import type { PlanTakeoff } from './hooks/usePlanTakeoff';

const SAMPLES = 40;
const MIN_MS = 60_000;

/** Three steps are enough to answer "is it light": the twilight bands collapse into one. */
type Light = 'day' | 'twilight' | 'night';

const LIGHT_CLASS: Record<Light, string> = {
  day: 'bg-warning',
  twilight: 'bg-info/40',
  night: 'bg-background',
};

function toLight(phase: LightPhase): Light {
  if (phase === 'day') return 'day';
  if (phase === 'night') return 'night';
  return 'twilight';
}

function formatInZone(ms: number, timeZone: string): string {
  return new Date(ms).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    hour12: false,
  });
}

function dateInZone(ms: number, timeZone: string): string {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone });
}

interface Props {
  departure: PlanEndpoint;
  arrival: PlanEndpoint;
  /** Departure, en-route fixes and arrival, in flying order. */
  routePoints: RoutePoint[];
  eteMinutes: number;
  /** The plan's takeoff time, shared with the header and the winds. */
  takeoff: PlanTakeoff;
}

export function LightSection({ departure, arrival, routePoints, eteMinutes, takeoff }: Props) {
  const { t } = useTranslation();
  const { takeoffMs, nowMs, departureZone: depTz } = takeoff;
  const setTakeoffMs = takeoff.setTakeoff;
  const setPreview = useSolarStore((s) => s.setPreview);

  const arrTz = useMemo(
    () => timeZoneAt(arrival.latitude, arrival.longitude),
    [arrival.latitude, arrival.longitude]
  );

  // Secondary detail: closed until asked for, so the planner opens on the route itself.
  const [open, setOpen] = useState(false);

  const landingMs = takeoffMs + eteMinutes * MIN_MS;
  const depLight = toLight(phaseAt(takeoffMs, departure.latitude, departure.longitude));
  const arrLight = toLight(phaseAt(landingMs, arrival.latitude, arrival.longitude));

  const bands = useMemo(
    () => sampleRoute(routePoints, takeoffMs, landingMs, SAMPLES).map(toLight),
    [routePoints, takeoffMs, landingMs]
  );

  const goals = useMemo(() => {
    const out = {} as Record<LightGoal, number | null>;
    for (const goal of LIGHT_GOALS) {
      out[goal] = solveTakeoff(goal, { points: routePoints, eteMinutes, fromMs: nowMs });
    }
    return out;
  }, [routePoints, eteMinutes, nowMs]);
  const activeGoal = LIGHT_GOALS.find((goal) => goals[goal] === takeoffMs) ?? '';

  const onTimeInput = (value: string) => {
    const clock = parseClockTime(value);
    if (clock) takeoff.setClock(depTz, clock.hours, clock.minutes);
  };

  // Hovering the band scrubs through the flight (0 is takeoff, 1 is landing);
  // a click pins the position so it survives the mouse leaving, and a click
  // on the pin lets go. With nothing pinned the map shows the moment the
  // chosen goal is about: landing for the landing goals, takeoff otherwise.
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const scrub = hover ?? pinned;
  const restMs =
    activeGoal === 'dawnArrival' || activeGoal === 'duskArrival' ? landingMs : takeoffMs;
  const scrubMs = scrub === null ? null : takeoffMs + scrub * eteMinutes * MIN_MS;
  const previewMs = scrubMs ?? restMs;
  const scrubLabel = useMemo(() => {
    if (scrub === null || scrubMs === null) return null;
    const { latitude, longitude } = routePointAt(routePoints, scrub);
    return t('planBuilder.light.scrubLabel', {
      time: formatInZone(scrubMs, 'UTC'),
      phase: t(`planBuilder.light.phase.${toLight(phaseAt(scrubMs, latitude, longitude))}`),
    });
  }, [scrub, scrubMs, routePoints, t]);
  const isTomorrow = dateInZone(takeoffMs, depTz) !== dateInZone(nowMs, depTz);

  const fractionAt = (e: React.MouseEvent<HTMLDivElement>): number | null => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    if (width <= 0) return null;
    return Math.min(1, Math.max(0, (e.clientX - left) / width));
  };

  // Light the map for the moment being previewed, and hand it back to the
  // live clock when the section goes away.
  useEffect(() => {
    setPreview(open ? previewMs : null);
  }, [open, previewMs, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <section className="space-y-3">
        <CollapsibleTrigger className="group xp-section-heading hover:text-foreground flex w-full items-center gap-2 text-left transition-colors">
          <span className="min-w-0 truncate">{t('planBuilder.sections.light')}</span>
          <ChevronRight className="ml-auto h-4 w-4 shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-90" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="xp-label min-w-0 truncate">{t('planBuilder.light.takeoff')}</span>
              <TimeInput value={formatInZone(takeoffMs, depTz)} onCommit={onTimeInput} />
              {isTomorrow && (
                <span className="text-muted-foreground min-w-0 truncate text-xs">
                  {t('planBuilder.light.tomorrow')}
                </span>
              )}
              <Button
                variant="ghost"
                size="xs"
                className="ml-auto shrink-0"
                onClick={() => setTakeoffMs(nowMs)}
                disabled={takeoffMs === nowMs}
              >
                {t('planBuilder.light.now')}
              </Button>
            </div>
            <Select
              value={activeGoal}
              onValueChange={(goal) => {
                const solved = goals[goal as LightGoal];
                if (solved !== null && solved !== undefined) setTakeoffMs(solved);
              }}
            >
              <SelectTrigger className="h-8 w-full text-xs">
                <SelectValue placeholder={t('planBuilder.light.planFor')} />
              </SelectTrigger>
              <SelectContent>
                {LIGHT_GOALS.map((goal) => (
                  <SelectItem key={goal} value={goal} disabled={goals[goal] === null}>
                    {t(`planBuilder.light.goal.${goal}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2">
              <Endpoint
                icao={departure.icao}
                time={formatInZone(takeoffMs, depTz)}
                light={depLight}
              />
              <div
                className="relative min-w-0 flex-1 cursor-crosshair py-1"
                onMouseMove={(e) => setHover(fractionAt(e))}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  const f = fractionAt(e);
                  if (f === null) return;
                  // Clicking on the pin releases it; anywhere else moves it.
                  setPinned(pinned !== null && Math.abs(f - pinned) < 0.02 ? null : f);
                }}
              >
                <div className="border-border flex h-3 overflow-hidden rounded-sm border">
                  {bands.map((light, i) => (
                    <div key={i} className={cn('flex-1', LIGHT_CLASS[light])} />
                  ))}
                </div>
                {scrub !== null && (
                  <div
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute top-0 bottom-0 w-px',
                      hover === null ? 'bg-primary' : 'bg-foreground'
                    )}
                    style={{ left: `${scrub * 100}%` }}
                  />
                )}
                {scrub !== null && scrubLabel && (
                  <div
                    aria-hidden
                    className="bg-popover text-popover-foreground border-border pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 rounded-sm border px-1.5 py-0.5 font-mono text-xs whitespace-nowrap tabular-nums"
                    style={{ left: `${scrub * 100}%` }}
                  >
                    {scrubLabel}
                  </div>
                )}
              </div>
              <Endpoint
                icao={arrival.icao}
                time={formatInZone(landingMs, arrTz)}
                light={arrLight}
                align="right"
              />
            </div>
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

function Endpoint({
  icao,
  time,
  light,
  align = 'left',
}: {
  icao: string;
  /** Local clock time at this end of the flight. */
  time: string;
  light: Light;
  align?: 'left' | 'right';
}) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex shrink-0 flex-col leading-tight', align === 'right' && 'text-right')}>
      <span className="xp-value font-semibold">{icao}</span>
      <span className="text-muted-foreground font-mono text-xs tabular-nums">{time}</span>
      <span className="text-muted-foreground text-xs">{t(`planBuilder.light.phase.${light}`)}</span>
    </div>
  );
}
