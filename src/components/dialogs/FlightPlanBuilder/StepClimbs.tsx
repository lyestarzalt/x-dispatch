import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, TrendingDown, TrendingUp, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import {
  type StepStatus,
  removeRouteStep,
  routeSteps,
  setRouteStep,
  stepNote,
} from '@/lib/flightplan/builder/stepClimbs';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import type { Feet, Knots } from '@/types/units';

const FLOWN: StepStatus = 'flown';
/** A new step is offered this far above the level before it. */
const NEXT_STEP_FT = 2000;

/**
 * The plan's changes of cruise level: one chip per step filed in the route, and a button that
 * files another at a fix of the route.
 */
export function StepClimbs({
  statuses,
  cruiseSpeedKt,
}: {
  /** What became of each filed step, in route order. */
  statuses: StepStatus[];
  /** The profile's cruise speed, filed with a new step; null without a profile. */
  cruiseSpeedKt: Knots | null;
}) {
  const { t } = useTranslation();
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const result = usePlanBuilderStore((s) => s.result);
  const setRouteSteps = usePlanBuilderStore((s) => s.setRouteSteps);
  const steps = useMemo(() => routeSteps(routeText), [routeText]);
  // The route's own fixes, without the airports at its ends.
  const enroute = useMemo(() => result?.plan.waypoints.slice(1, -1) ?? [], [result]);

  const [open, setOpen] = useState(false);
  const [fix, setFix] = useState('');
  const [level, setLevel] = useState('');
  const lastLevel = steps[steps.length - 1]?.altitudeFt ?? cruiseAltitudeFt;

  const onOpenChange = (next: boolean) => {
    if (next) {
      setFix('');
      setLevel(lastLevel ? String(lastLevel + NEXT_STEP_FT) : '');
    }
    setOpen(next);
  };
  const feet = Math.round(Number(level) / 100) * 100;
  const valid = fix !== '' && level.trim() !== '' && Number.isFinite(feet) && feet > 0;
  const add = () => {
    if (!valid) return;
    const text = setRouteStep(
      routeText,
      enroute,
      Number(fix),
      stepNote(feet as Feet, cruiseSpeedKt)
    );
    if (text === null) {
      toast.error(t('planBuilder.steps.cannotFile'));
      return;
    }
    setRouteSteps(text);
    setOpen(false);
  };

  if (enroute.length === 0 && steps.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground min-w-0 truncate">{t('planBuilder.steps.title')}</span>
      {steps.map((step, i) => {
        const status = statuses[i] ?? FLOWN;
        const before = steps[i - 1]?.altitudeFt ?? cruiseAltitudeFt ?? 0;
        const Trend = step.altitudeFt < before ? TrendingDown : TrendingUp;
        return (
          <Tooltip key={`${step.fix}-${i}`}>
            <TooltipTrigger asChild>
              <Badge
                variant={status === FLOWN ? 'outline' : 'warning'}
                className="shrink-0 gap-1 py-0 pr-0.5 pl-1.5 font-mono font-normal"
              >
                {step.fix}
                <Trend className="h-3.5 w-3.5" />
                {formatLevel(step.altitudeFt)}
                <button
                  type="button"
                  className="hover:text-foreground text-muted-foreground rounded-sm p-0.5"
                  aria-label={t('planBuilder.steps.remove', { fix: step.fix })}
                  onClick={() => setRouteSteps(removeRouteStep(routeText, i))}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              {t(`planBuilder.steps.status.${status}`, {
                fix: step.fix,
                level: formatLevel(step.altitudeFt),
              })}
            </TooltipContent>
          </Tooltip>
        );
      })}
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="shrink-0" disabled={enroute.length === 0}>
            <Plus className="h-3.5 w-3.5" />
            {t('planBuilder.steps.add')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 space-y-3">
          <p className="text-muted-foreground text-xs">{t('planBuilder.steps.hint')}</p>
          <div className="flex items-center gap-2">
            <Select value={fix} onValueChange={setFix}>
              <SelectTrigger className="h-8 min-w-0 flex-1 font-mono text-xs">
                <SelectValue placeholder={t('planBuilder.steps.fix')} />
              </SelectTrigger>
              <SelectContent>
                {enroute.map((wp, i) => (
                  <SelectItem key={`${wp.id}-${i}`} value={String(i)} className="font-mono text-xs">
                    {wp.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="text"
              inputMode="numeric"
              value={level}
              onChange={(e) => setLevel(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add();
              }}
              placeholder={t('planBuilder.steps.level')}
              aria-label={t('planBuilder.steps.level')}
              className="h-8 w-20 shrink-0 px-1.5 font-mono text-xs tabular-nums"
            />
          </div>
          <Button size="xs" className="w-full" onClick={add} disabled={!valid}>
            {t('planBuilder.steps.add')}
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  );
}
