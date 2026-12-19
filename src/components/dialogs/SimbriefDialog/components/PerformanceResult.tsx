import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useOfpUnits } from '@/hooks/useOfpUnits';
import type { PerformanceSummary } from '@/lib/simbrief/performanceCalc';
import { cn } from '@/lib/utils/helpers';

const SETTING_LABELS = {
  flaps: 'simbriefDialog.calc.flaps',
  thrust: 'simbriefDialog.calc.thrust',
  bleeds: 'simbriefDialog.calc.bleeds',
  anti_ice: 'simbriefDialog.calc.antiIce',
  brakes: 'simbriefDialog.calc.brakes',
  reversers: 'simbriefDialog.calc.reversers',
} as const;

const DISTANCE_LABELS = {
  acceleratestop: 'simbriefDialog.calc.accelerateStop',
  accelerate_go: 'simbriefDialog.calc.accelerateGo',
  actual: 'simbriefDialog.calc.landingDistance',
  factored: 'simbriefDialog.calc.factoredDistance',
} as const;

/**
 * A takeoff or landing calculation: the speeds to fly, the configuration, how much of the
 * runway it takes, the wind on that runway and the weight limit. SimBrief's own text report
 * is one click away.
 */
export function PerformanceResult({ summary }: { summary: PerformanceSummary }) {
  const { t } = useTranslation();
  const units = useOfpUnits(summary.weightUnits);
  const { availableFt, distances, sufficientRunway, headwindKt, crosswindKt } = summary;
  const neededFt = Math.max(0, ...distances.map((d) => d.ft));
  const share = (ft: number) => (availableFt ? Math.min(100, (ft / availableFt) * 100) : 0);
  // Wind and V-speeds are knots by convention, whatever the speed unit in Settings.
  const knots = (value: number) => `${Math.abs(Math.round(value))} ${t('units.kt')}`;
  const celsius = (value: number) => t('simbriefDialog.calc.celsius', { value: Math.round(value) });
  const conditions = [
    summary.wind && `${summary.wind} ${t('units.kt')}`,
    summary.temperatureC !== null && celsius(summary.temperatureC),
    summary.altimeter,
    summary.surface,
  ].filter(Boolean);

  return (
    <div className="space-y-5 border-t pt-4">
      {!sufficientRunway && (
        <p className="border-destructive/40 bg-destructive/5 text-destructive rounded-lg border p-3 text-sm">
          {t('simbriefDialog.calc.tooShort')}
        </p>
      )}

      {summary.speeds.length > 0 && (
        <dl className="grid grid-cols-4 gap-3">
          {summary.speeds.map((speed) => (
            <div key={speed.label} className="min-w-0 space-y-0.5">
              <dt className="text-muted-foreground truncate text-xs">{speed.label}</dt>
              <dd className="text-primary truncate font-mono text-xl font-bold">
                {knots(speed.kt)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {summary.settings.length > 0 && (
        <dl className="grid grid-cols-4 gap-3">
          {summary.settings.map((setting) => (
            <Fact
              key={setting.name}
              label={t(SETTING_LABELS[setting.name])}
              value={
                setting.name === 'thrust' && summary.flexTemperatureC !== null
                  ? `${setting.value} ${celsius(summary.flexTemperatureC)}`
                  : setting.value
              }
            />
          ))}
        </dl>
      )}

      {availableFt !== null && distances.length > 0 && (
        <div className="space-y-2">
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <span className="xp-label min-w-0 truncate">
              {t('simbriefDialog.calc.runwayIdent', { ident: summary.runwayIdent })}
            </span>
            <span className="xp-value shrink-0">
              {t('simbriefDialog.calc.ofAvailable', {
                needed: units.length(neededFt),
                available: units.length(availableFt),
              })}
            </span>
          </div>
          {/* The runway, to scale: what the calculation takes, filled from the threshold. */}
          <div className="bg-muted relative h-2.5 overflow-hidden rounded-sm">
            <div
              className={cn('h-full', sufficientRunway ? 'bg-primary/60' : 'bg-destructive/70')}
              style={{ width: `${share(neededFt)}%` }}
            />
            {distances.map((d) => (
              <span
                key={d.name}
                className="bg-background absolute top-0 h-full w-px"
                style={{ left: `${share(d.ft)}%` }}
              />
            ))}
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {distances.map((d) => (
              <Fact key={d.name} label={t(DISTANCE_LABELS[d.name])} value={units.length(d.ft)} />
            ))}
          </dl>
        </div>
      )}

      <dl className="grid grid-cols-4 gap-3">
        {headwindKt !== null && (
          <Fact
            label={
              headwindKt < 0 ? t('simbriefDialog.calc.tailwind') : t('simbriefDialog.calc.headwind')
            }
            value={knots(headwindKt)}
          />
        )}
        {crosswindKt !== null && (
          <Fact label={t('simbriefDialog.calc.crosswind')} value={knots(crosswindKt)} />
        )}
        {summary.maxWeight !== null && (
          <div className="col-span-2 min-w-0">
            <Fact
              label={summary.limit || t('simbriefDialog.calc.maxWeight')}
              value={units.ofpWeight(summary.maxWeight)}
            />
          </div>
        )}
      </dl>

      {conditions.length > 0 && (
        <p className="text-muted-foreground truncate text-xs">
          {t('simbriefDialog.calc.workedOutWith', { conditions: conditions.join(', ') })}
        </p>
      )}

      {summary.report && (
        <Collapsible>
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-xs transition-colors">
            <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-90" />
            {t('simbriefDialog.calc.report')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="text-muted-foreground mt-2 overflow-x-auto font-mono text-xs whitespace-pre">
              {summary.report}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-muted-foreground truncate text-xs">{label}</dt>
      <dd className="xp-value truncate">{value}</dd>
    </div>
  );
}
