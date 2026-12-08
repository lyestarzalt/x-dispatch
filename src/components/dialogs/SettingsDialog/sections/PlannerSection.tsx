import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUnits } from '@/hooks/useUnits';
import { formatDuration } from '@/lib/flightRecorder/format';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import type {
  AirwayPreference,
  ApproachPreference,
  RestrictedAirspacePolicy,
} from '@/lib/flightplan/builder/types';
import { PLAN_EXPORT_FORMATS, type PlanExportFormatId } from '@/lib/flightplan/export/formats';
import { cn } from '@/lib/utils/helpers';
import { useSettingsStore } from '@/stores/settingsStore';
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
import { AircraftProfiles } from './PlannerSection/AircraftProfiles';

const AIRWAY_OPTIONS: { value: AirwayPreference; labelKey: string }[] = [
  { value: 'cruise', labelKey: 'settings.planner.airwaysCruise' },
  { value: 'high', labelKey: 'settings.planner.airwaysHigh' },
  { value: 'low', labelKey: 'settings.planner.airwaysLow' },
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

const RESERVE_MAX: Minutes = 120;
const formatMinutes = (minutes: number) => formatDuration(minutes * 60);

export function PlannerSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const planner = useSettingsStore((s) => s.planner);
  const updatePlanner = useSettingsStore((s) => s.updatePlannerSettings);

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
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.procedures')}>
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
          disabled={!planner.suggestProcedures}
        />
        <SettingsToggleRow
          title={t('settings.planner.windRunwayHint')}
          description={t('settings.planner.windRunwayHintDesc')}
          checked={planner.windRunwayHint}
          onCheckedChange={(windRunwayHint) => updatePlanner({ windRunwayHint })}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.alternate')}>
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
          disabled={!planner.suggestAlternate}
        />
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.planner.fuel')}>
        <SettingsSliderRow
          title={t('settings.planner.reserve')}
          description={t('settings.planner.reserveDesc')}
          value={planner.reserveMinutes}
          defaultValue={45}
          min={0}
          max={Math.max(RESERVE_MAX, planner.reserveMinutes)}
          step={5}
          formatValue={formatMinutes}
          onCommit={(reserveMinutes) =>
            updatePlanner({ reserveMinutes: reserveMinutes as Minutes })
          }
          resetLabel={t('settings.planner.reset')}
        />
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
        <SettingsSliderRow
          title={t('settings.planner.taxi')}
          description={t('settings.planner.taxiDesc')}
          value={planner.taxiMinutes}
          defaultValue={10}
          min={0}
          max={30}
          step={1}
          formatValue={formatMinutes}
          onCommit={(taxiMinutes) => updatePlanner({ taxiMinutes: taxiMinutes as Minutes })}
          resetLabel={t('settings.planner.reset')}
        />
        <SettingsToggleRow
          title={t('settings.planner.windsAloft')}
          description={t('settings.planner.windsAloftDesc')}
          checked={planner.windsAloft}
          onCheckedChange={(windsAloft) => updatePlanner({ windsAloft })}
        />
      </SettingsSectionBlock>

      <AircraftProfiles />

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
