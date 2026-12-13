import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Check,
  Fuel,
  History,
  ListOrdered,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AircraftProfileDialog,
  type AircraftProfileTarget,
} from '@/components/dialogs/AircraftProfileDialog';
import { Button } from '@/components/ui/button';
import { IcaoCode } from '@/components/ui/icao-code';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useUnits } from '@/hooks/useUnits';
import { formatDuration } from '@/lib/flightRecorder/format';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import type { FuelPlan } from '@/lib/performance/fuelPlan';
import type { MeasuredType } from '@/lib/performance/recorded';
import type { PlanWeights, WeightCheck } from '@/lib/performance/weights';
import { cn } from '@/lib/utils/helpers';
import type { Feet, Milliseconds, Minutes, Pounds } from '@/types/units';
import { NavLogDialog } from './NavLogDialog';
import type { PlanWind } from './hooks/usePlanFuel';

interface FuelStatProps {
  label: string;
  /** The plan's fuel; null while there is none to show. */
  plan: FuelPlan | null;
  /** The aircraft the plan is flown with; null when none is known. */
  aircraft: AircraftProfileTarget | null;
  hasProfile: boolean;
  /** The figures are the pilot's own, not the built-in ones. */
  pilotProfile: boolean;
  /**
   * What the pilot's flights measured of a type with no profile: the plan's figures once
   * complete, else what is still to fly.
   */
  measured: MeasuredType | null;
  contingencyPercent: number;
  alternateIcao: string | null;
  source: string | null;
  profileAltitudeFt: Feet | null;
  wind: PlanWind;
  /** Weighed with the Flight setup payload; null unless Flight setup has this type. */
  weights: PlanWeights | null;
  /** Puts the block fuel in Flight setup's tanks; null when it has another type. */
  onLoadFuel: (() => void) | null;
  /** The Flight setup aircraft when it is another type. */
  otherSetupAircraft: string | null;
  /** The airway or procedure each waypoint is reached by, for the nav log. */
  vias: (string | undefined)[];
  /** Route heading of the nav log: `EGLL → LFPG · B738`. */
  navLogTitle: string;
  /** When the plan takes off, for the nav log's times. */
  takeoffMs: Milliseconds;
}

const time = (minutes: Minutes) => formatDuration(minutes * 60);
/** The stages of the plan, in flying order; keys of `FuelPlan` and of `planBuilder.fuelPlan`. */
const STAGES = ['climb', 'cruise', 'descent'] as const;

function Row({
  label,
  minutes,
  lbs,
  strong = false,
}: {
  label: ReactNode;
  minutes?: Minutes;
  lbs: Pounds;
  strong?: boolean;
}) {
  const units = useUnits();
  return (
    <>
      <span className={strong ? 'text-foreground text-sm' : 'xp-label truncate'}>{label}</span>
      <span className="text-muted-foreground text-right font-mono text-xs tabular-nums">
        {minutes !== undefined ? time(minutes) : ''}
      </span>
      <span
        className={
          strong ? 'xp-value-primary text-right font-bold' : 'xp-value text-right tabular-nums'
        }
      >
        {units.weight(lbs)}
      </span>
    </>
  );
}

function WeightRow({ label, check }: { label: string; check: WeightCheck }) {
  const { t } = useTranslation();
  const units = useUnits();
  return (
    <>
      <span className="xp-label truncate">{label}</span>
      <span className="text-muted-foreground text-right font-mono text-xs tabular-nums">
        {check.limitLbs !== null
          ? t('planBuilder.fuelPlan.max', { value: units.weight(check.limitLbs) })
          : ''}
      </span>
      <span className={cn('xp-value text-right tabular-nums', check.over && 'text-destructive')}>
        {units.weight(check.lbs)}
      </span>
    </>
  );
}

/**
 * Block fuel in the planner's read-out; a click opens the breakdown a dispatcher would read.
 * Without a profile there is no figure, only the reason.
 */
export function FuelStat({
  label,
  plan,
  aircraft,
  hasProfile,
  pilotProfile,
  measured,
  contingencyPercent,
  alternateIcao,
  source,
  profileAltitudeFt,
  wind,
  weights,
  onLoadFuel,
  otherSetupAircraft,
  vias,
  navLogTitle,
  takeoffMs,
}: FuelStatProps) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const [editing, setEditing] = useState<AircraftProfileTarget | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [navLogOpen, setNavLogOpen] = useState(false);
  // The block fuel last put in the tanks, so the button shows done until the plan changes.
  const [loadedLbs, setLoadedLbs] = useState<number | null>(null);
  const icaoType = aircraft?.aircraftType ?? null;
  const editor = (
    <AircraftProfileDialog target={editing} onOpenChange={(open) => !open && setEditing(null)} />
  );

  // A type without figures gets a way to add them, never a dead end. One the pilot has
  // flown says which stages its flights still lack; the editor opens with those measured.
  if (aircraft && !hasProfile) {
    const needs = measured
      ? new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
          measured.missing.map((stage) => t(`planBuilder.fuelPlan.${stage}`))
        )
      : null;
    return (
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-muted-foreground truncate text-xs">{label}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="link"
              size="xs"
              className="h-auto justify-start gap-1 p-0 text-sm"
              onClick={() => setEditing(aircraft)}
            >
              {needs ? <History className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span className="truncate">
                {needs
                  ? t('planBuilder.fuelPlan.measuredNeeds', { stages: needs })
                  : t('planBuilder.fuelPlan.addProfile')}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent className="max-w-60">
            {needs
              ? t('planBuilder.fuelPlan.measuredNeedsHint', { type: icaoType, stages: needs })
              : t('planBuilder.fuelPlan.addProfileHint', { type: icaoType })}
          </TooltipContent>
        </Tooltip>
        {editor}
      </div>
    );
  }

  if (!hasProfile || !plan) {
    const value = <span className="xp-value truncate font-semibold">—</span>;
    return (
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-muted-foreground truncate text-xs">{label}</span>
        {!aircraft ? (
          <Tooltip>
            <TooltipTrigger asChild>{value}</TooltipTrigger>
            <TooltipContent className="max-w-60">
              {t('planBuilder.fuelPlan.noAircraft')}
            </TooltipContent>
          </Tooltip>
        ) : (
          value
        )}
      </div>
    );
  }

  return (
    <Popover open={breakdownOpen} onOpenChange={setBreakdownOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex min-w-0 flex-col gap-0.5 text-left focus:outline-none"
        >
          <span className="text-muted-foreground truncate text-xs">{label}</span>
          <span
            className={
              'xp-value decoration-muted-foreground/50 group-hover:text-primary truncate font-semibold tabular-nums underline decoration-dotted underline-offset-4 ' +
              (plan.exceedsUsableFuel ? 'text-warning' : '')
            }
          >
            {units.weight(plan.blockFuelLbs)}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-96 space-y-3 p-4" align="end">
        <div className="flex items-center justify-between gap-2">
          <span className="xp-section-heading">{t('planBuilder.fuelPlan.title')}</span>
          {icaoType && <IcaoCode className="text-sm">{icaoType}</IcaoCode>}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {STAGES.map((stage) => (
            <div key={stage} className="flex min-w-0 flex-col gap-0.5">
              <span className="text-muted-foreground truncate text-xs">
                {t(`planBuilder.fuelPlan.${stage}`)}
              </span>
              <span className="xp-value truncate tabular-nums">{time(plan[stage].minutes)}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 gap-y-1.5">
          <Row
            label={t('planBuilder.fuelPlan.trip')}
            minutes={plan.tripMinutes}
            lbs={plan.tripFuelLbs}
          />
          <Row
            label={t('planBuilder.fuelPlan.contingency', { percent: contingencyPercent })}
            lbs={plan.contingencyFuelLbs}
          />
          {plan.alternate && alternateIcao && (
            <Row
              label={t('planBuilder.fuelPlan.alternate', { icao: alternateIcao })}
              minutes={plan.alternate.minutes}
              lbs={plan.alternate.fuelLbs}
            />
          )}
          <Row label={t('planBuilder.fuelPlan.reserve')} lbs={plan.reserveFuelLbs} />
          {plan.extraFuelLbs > 0 && (
            <Row label={t('planBuilder.fuelPlan.extra')} lbs={plan.extraFuelLbs} />
          )}
          <Row label={t('planBuilder.fuelPlan.taxi')} lbs={plan.taxiFuelLbs} />
          <div className="bg-muted col-span-3 my-0.5 h-px" />
          <Row label={t('planBuilder.fuelPlan.block')} lbs={plan.blockFuelLbs} strong />
        </div>

        <p className="text-muted-foreground text-xs">
          {wind === 'forecast' && plan.averageTailwindKt !== null
            ? t(
                plan.averageTailwindKt >= 0
                  ? 'planBuilder.fuelPlan.windTail'
                  : 'planBuilder.fuelPlan.windHead',
                { value: Math.abs(Math.round(plan.averageTailwindKt)) }
              )
            : t(`planBuilder.fuelPlan.wind.${wind}`)}
        </p>

        {weights ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3 gap-y-1.5">
            <Row label={t('planBuilder.fuelPlan.payload')} lbs={weights.payloadLbs} />
            <WeightRow label={t('planBuilder.fuelPlan.zeroFuel')} check={weights.zeroFuel} />
            <WeightRow label={t('planBuilder.fuelPlan.takeoff')} check={weights.takeoff} />
            <WeightRow label={t('planBuilder.fuelPlan.landing')} check={weights.landing} />
          </div>
        ) : (
          otherSetupAircraft && (
            <p className="text-muted-foreground text-xs">
              {t('planBuilder.fuelPlan.otherSetup', { name: otherSetupAircraft, type: icaoType })}
            </p>
          )
        )}

        {plan.exceedsUsableFuel && (
          <p className="text-warning flex items-start gap-1.5 text-xs">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {t('planBuilder.fuelPlan.overTanks')}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {plan.legs.length > 1 && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setBreakdownOpen(false);
                setNavLogOpen(true);
              }}
            >
              <ListOrdered className="h-3.5 w-3.5" />
              {t('planBuilder.fuelPlan.navLog')}
            </Button>
          )}
          {onLoadFuel && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                onLoadFuel();
                setLoadedLbs(plan.blockFuelLbs);
              }}
            >
              {loadedLbs === plan.blockFuelLbs ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Fuel className="h-3.5 w-3.5" />
              )}
              {loadedLbs === plan.blockFuelLbs
                ? t('planBuilder.fuelPlan.loaded')
                : t('planBuilder.fuelPlan.loadFuel')}
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground min-w-0 text-xs">
            {pilotProfile
              ? t('planBuilder.fuelPlan.sourcePilot')
              : measured
                ? t('planBuilder.fuelPlan.sourceMeasured', {
                    time: formatDuration(measured.seconds),
                  })
                : source && profileAltitudeFt
                  ? t('planBuilder.fuelPlan.sourceAt', {
                      source,
                      level: formatLevel(profileAltitudeFt),
                    })
                  : source
                    ? t('planBuilder.fuelPlan.source', { source })
                    : null}
          </p>
          {aircraft && (
            <Button
              variant="outline"
              size="xs"
              className="shrink-0"
              onClick={() => {
                setBreakdownOpen(false);
                setEditing(aircraft);
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('planBuilder.fuelPlan.editProfile')}
            </Button>
          )}
        </div>
      </PopoverContent>
      {editor}
      <NavLogDialog
        open={navLogOpen}
        onOpenChange={setNavLogOpen}
        plan={plan}
        vias={vias}
        title={navLogTitle}
        takeoffMs={takeoffMs}
      />
    </Popover>
  );
}
