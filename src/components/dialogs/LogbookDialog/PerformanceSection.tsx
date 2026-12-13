import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import {
  AircraftProfileDialog,
  type AircraftProfileTarget,
} from '@/components/dialogs/AircraftProfileDialog';
import { DesktopOnly } from '@/components/remote/DesktopOnly';
import { Button } from '@/components/ui/button';
import { useUnits } from '@/hooks/useUnits';
import { formatDuration } from '@/lib/flightRecorder/format';
import { aircraftChoices, fuelTypeOfClass } from '@/lib/performance';
import { STAGE_KEYS } from '@/lib/performance/profileForm';
import type { RecordedPerformance } from '@/lib/performance/recorded';
import { useAircraftList } from '@/queries';
import { useSettingsStore } from '@/stores/settingsStore';
import type { FlightAircraft } from '@/types/flightRecorder';
import type { Pounds } from '@/types/units';

interface PerformanceSectionProps {
  performance: RecordedPerformance;
  aircraft: FlightAircraft;
}

/**
 * What the flight measured of the aircraft, stage by stage, and the way into the profile
 * editor with those figures filled in. A stage the flight never entered says so; it has
 * no figure.
 */
export function PerformanceSection({ performance, aircraft }: PerformanceSectionProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const unitChoice = useSettingsStore((s) => s.map.units);
  const { data: installed } = useAircraftList();
  const [editing, setEditing] = useState<AircraftProfileTarget | null>(null);

  const icao = aircraft.icao?.trim().toUpperCase() ?? '';
  const openEditor = () => {
    // The installed aircraft of this type gives the tank size and the fuel it burns.
    const match = aircraftChoices(installed ?? []).find((c) => c.installed && c.icao === icao);
    setEditing({
      aircraftType: icao,
      name: aircraft.name ?? match?.name ?? icao,
      usableFuelLbs: match?.usableFuelLbs ?? null,
      fuelType: match ? fuelTypeOfClass(match.cls) : undefined,
      recorded: performance,
    });
  };

  const number = (value: number) => Math.round(value).toLocaleString();

  return (
    <section className="border-border/50 bg-card/60 rounded-lg border p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="xp-section-heading">{t('logbook.performance.title')}</h3>
          <p className="text-muted-foreground mt-1 truncate text-xs">
            {t('logbook.performance.hint')}
          </p>
        </div>
        <DesktopOnly>
          <Button size="sm" variant="outline" className="shrink-0" onClick={openEditor}>
            <SlidersHorizontal className="h-4 w-4" />
            {t('logbook.performance.use')}
          </Button>
        </DesktopOnly>
      </div>

      <div className="grid grid-cols-[5.5rem_repeat(4,minmax(0,1fr))] items-baseline gap-x-4 gap-y-2">
        <span />
        <span className="xp-label truncate text-right">
          {t('profileEditor.speed', { unit: t(`units.${unitChoice.speed}`) })}
        </span>
        <span className="xp-label truncate text-right">
          {t('profileEditor.verticalSpeed', { unit: t(`units.${unitChoice.verticalSpeed}`) })}
        </span>
        <span className="xp-label truncate text-right">
          {t('profileEditor.fuelFlow', { unit: t(`units.${unitChoice.weight}`) })}
        </span>
        <span className="xp-label truncate text-right">{t('logbook.performance.time')}</span>

        {STAGE_KEYS.map((key) => {
          const stage = performance[key];
          if (!stage) {
            return (
              <div key={key} className="contents">
                <span className="xp-label truncate">{t(`planBuilder.fuelPlan.${key}`)}</span>
                <span className="text-muted-foreground col-span-4 truncate text-right text-xs">
                  {t('logbook.performance.notFlown')}
                </span>
              </div>
            );
          }
          return (
            <div key={key} className="contents">
              <span className="xp-label truncate">{t(`planBuilder.fuelPlan.${key}`)}</span>
              <span className="xp-value text-right tabular-nums">
                {number(units.speedF(stage.speedKt))}
              </span>
              <span className="xp-value truncate text-right tabular-nums">
                {'verticalSpeedFpm' in stage ? (
                  number(units.verticalSpeedF(stage.verticalSpeedFpm))
                ) : (
                  <span className="text-muted-foreground text-xs">
                    {t('logbook.performance.cruiseAt', {
                      altitude: units.altitude(stage.altitudeFt),
                    })}
                  </span>
                )}
              </span>
              <span className="xp-value text-right tabular-nums">
                {/* One hour's burn, in the weight unit. */}
                {number(units.weightF(stage.fuelFlowLbsPerHour as number as Pounds))}
              </span>
              <span className="text-muted-foreground text-right font-mono text-xs tabular-nums">
                {formatDuration(stage.seconds)}
              </span>
            </div>
          );
        })}
      </div>

      <AircraftProfileDialog target={editing} onOpenChange={(open) => !open && setEditing(null)} />
    </section>
  );
}
