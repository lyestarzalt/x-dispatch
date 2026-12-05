import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUnits } from '@/hooks/useUnits';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import type {
  AirwayPreference,
  ApproachPreference,
  RestrictedAirspacePolicy,
} from '@/lib/flightplan/builder/types';
import { PLAN_EXPORT_FORMATS, type PlanExportFormatId } from '@/lib/flightplan/export/formats';
import { cn } from '@/lib/utils/helpers';
import { type PlannerSettings, useSettingsStore } from '@/stores/settingsStore';
import type { Feet, Minutes, NauticalMiles } from '@/types/units';
import {
  SettingsChoiceRow,
  SettingsHeader,
  SettingsRow,
  SettingsSectionBlock,
  SettingsSliderRow,
  SettingsToggleRow,
} from '../primitives';
import type { SettingsSectionProps } from '../types';

const AIRWAY_OPTIONS: { value: AirwayPreference; labelKey: string }[] = [
  { value: 'cruise', labelKey: 'settings.planner.airwaysCruise' },
  { value: 'high', labelKey: 'settings.planner.airwaysHigh' },
  { value: 'low', labelKey: 'settings.planner.airwaysLow' },
];

const CLASS_OPTIONS: { value: PlannerSettings['defaultAircraftClass']; labelKey: string }[] = [
  { value: 'aircraft', labelKey: 'settings.planner.classAircraft' },
  { value: 'jet', labelKey: 'planBuilder.class.jet' },
  { value: 'turboprop', labelKey: 'planBuilder.class.turboprop' },
  { value: 'prop', labelKey: 'planBuilder.class.prop' },
];

const RESTRICTED_OPTIONS: { value: RestrictedAirspacePolicy; labelKey: string }[] = [
  { value: 'cross', labelKey: 'settings.planner.restrictedCross' },
  { value: 'avoid', labelKey: 'settings.planner.restrictedAvoid' },
];

const APPROACH_OPTIONS: { value: ApproachPreference; labelKey: string }[] = [
  { value: 'precision', labelKey: 'settings.planner.approachPrecision' },
  { value: 'rnav', labelKey: 'settings.planner.approachRnav' },
];

/** Ceilings offered for the suggested cruise; null is the class cap alone. */
const CEILING_OPTIONS: (Feet | null)[] = [
  null,
  5000,
  8000,
  10000,
  12000,
  15000,
  18000,
  20000,
  24000,
  28000,
  32000,
  36000,
  41000,
];
const NO_CEILING = 'none';

const ALTERNATE_RANGE_OPTIONS: NauticalMiles[] = [50, 100, 150, 250];

const RESERVE_MIN = 0;
const RESERVE_MAX = 180;

export function PlannerSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const planner = useSettingsStore((s) => s.planner);
  const updatePlanner = useSettingsStore((s) => s.updatePlannerSettings);
  const [reserveDraft, setReserveDraft] = useState<string | null>(null);

  const reserveText = reserveDraft ?? String(planner.reserveMinutes);
  const reserveParsed = Number.parseInt(reserveText, 10);
  const reserveInvalid =
    reserveDraft !== null &&
    (!Number.isFinite(reserveParsed) || reserveParsed < RESERVE_MIN || reserveParsed > RESERVE_MAX);
  const applyReserve = () => {
    if (!reserveInvalid && reserveDraft !== null) {
      updatePlanner({ reserveMinutes: reserveParsed as Minutes });
    }
    setReserveDraft(null);
  };

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader tab="planner" description={t('settings.planner.description')} />

      <SettingsSectionBlock title={t('settings.planner.routing')}>
        <SettingsToggleRow
          title={t('settings.planner.autoRouteNewPlan')}
          description={t('settings.planner.autoRouteNewPlanDesc')}
          checked={planner.autoRouteNewPlan}
          onCheckedChange={(autoRouteNewPlan) => updatePlanner({ autoRouteNewPlan })}
        />
        <SettingsChoiceRow
          title={t('settings.planner.airways')}
          description={t('settings.planner.airwaysDesc')}
          value={planner.airways}
          options={AIRWAY_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
          onChange={(airways) => updatePlanner({ airways })}
        />
        <SettingsToggleRow
          title={t('settings.planner.directLegs')}
          description={t('settings.planner.directLegsDesc')}
          checked={planner.directLegs}
          onCheckedChange={(directLegs) => updatePlanner({ directLegs })}
        />
        <SettingsChoiceRow
          title={t('settings.planner.restricted')}
          description={t('settings.planner.restrictedDesc')}
          value={planner.restrictedAirspace}
          options={RESTRICTED_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
          onChange={(restrictedAirspace) => updatePlanner({ restrictedAirspace })}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.fuel')}>
        <SettingsRow
          title={t('settings.planner.reserve')}
          description={t('settings.planner.reserveDesc')}
          htmlFor="planner-reserve-minutes"
          error={reserveInvalid ? t('settings.planner.reserveInvalid') : undefined}
        >
          <Input
            id="planner-reserve-minutes"
            inputMode="numeric"
            value={reserveText}
            aria-invalid={reserveInvalid}
            onChange={(e) => setReserveDraft(e.target.value)}
            onBlur={applyReserve}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            className="w-28 font-mono text-sm"
          />
        </SettingsRow>
        <SettingsSliderRow
          title={t('settings.planner.contingency')}
          description={t('settings.planner.contingencyDesc')}
          value={planner.contingencyPercent}
          defaultValue={5}
          min={0}
          max={15}
          step={1}
          onCommit={(contingencyPercent) => updatePlanner({ contingencyPercent })}
          resetLabel={t('settings.planner.reset')}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.suggestions')}>
        <SettingsChoiceRow
          title={t('settings.planner.class')}
          description={t('settings.planner.classDesc')}
          value={planner.defaultAircraftClass}
          options={CLASS_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
          onChange={(defaultAircraftClass) => updatePlanner({ defaultAircraftClass })}
        />
        <SettingsRow
          title={t('settings.planner.maxCruise')}
          description={t('settings.planner.maxCruiseDesc')}
          htmlFor="planner-max-cruise"
        >
          <Select
            value={
              planner.maxCruiseAltitudeFt === null
                ? NO_CEILING
                : String(planner.maxCruiseAltitudeFt)
            }
            onValueChange={(value) =>
              updatePlanner({
                maxCruiseAltitudeFt: value === NO_CEILING ? null : (Number(value) as Feet),
              })
            }
          >
            <SelectTrigger id="planner-max-cruise" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CEILING_OPTIONS.map((ft) => (
                <SelectItem key={ft ?? NO_CEILING} value={ft === null ? NO_CEILING : String(ft)}>
                  {ft === null
                    ? t('settings.planner.maxCruiseNone')
                    : ft >= 18000
                      ? formatLevel(ft)
                      : units.altitude(ft)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsToggleRow
          title={t('settings.planner.suggestProcedures')}
          description={t('settings.planner.suggestProceduresDesc')}
          checked={planner.suggestProcedures}
          onCheckedChange={(suggestProcedures) => updatePlanner({ suggestProcedures })}
        />
        <SettingsChoiceRow
          title={t('settings.planner.approach')}
          description={t('settings.planner.approachDesc')}
          value={planner.approachPreference}
          options={APPROACH_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
          onChange={(approachPreference) => updatePlanner({ approachPreference })}
        />
        <SettingsToggleRow
          title={t('settings.planner.suggestAlternate')}
          description={t('settings.planner.suggestAlternateDesc')}
          checked={planner.suggestAlternate}
          onCheckedChange={(suggestAlternate) => updatePlanner({ suggestAlternate })}
        />
        <SettingsChoiceRow
          title={t('settings.planner.alternateRange')}
          description={t('settings.planner.alternateRangeDesc')}
          value={String(planner.alternateMaxNm)}
          options={ALTERNATE_RANGE_OPTIONS.map((nm) => ({
            value: String(nm),
            label: units.distance(nm, 0),
          }))}
          onChange={(value) => updatePlanner({ alternateMaxNm: Number(value) as NauticalMiles })}
        />
        <SettingsToggleRow
          title={t('settings.planner.windRunwayHint')}
          description={t('settings.planner.windRunwayHintDesc')}
          checked={planner.windRunwayHint}
          onCheckedChange={(windRunwayHint) => updatePlanner({ windRunwayHint })}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.saving')}>
        <SettingsRow
          title={t('settings.planner.format')}
          description={t('settings.planner.formatDesc')}
          htmlFor="planner-export-format"
        >
          <Select
            value={planner.exportFormat}
            onValueChange={(value) => updatePlanner({ exportFormat: value as PlanExportFormatId })}
          >
            <SelectTrigger id="planner-export-format" className="w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PLAN_EXPORT_FORMATS.map((format) => (
                <SelectItem key={format.id} value={format.id}>
                  {format.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsToggleRow
          title={t('settings.planner.askFileName')}
          description={t('settings.planner.askFileNameDesc')}
          checked={planner.askFileName}
          onCheckedChange={(askFileName) => updatePlanner({ askFileName })}
        />
      </SettingsSectionBlock>
    </div>
  );
}
