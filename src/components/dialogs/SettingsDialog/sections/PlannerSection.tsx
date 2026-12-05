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
import type { AirwayPreference } from '@/lib/flightplan/builder/types';
import { PLAN_EXPORT_FORMATS, type PlanExportFormatId } from '@/lib/flightplan/export/formats';
import { cn } from '@/lib/utils/helpers';
import { type PlannerSettings, useSettingsStore } from '@/stores/settingsStore';
import type { Minutes } from '@/types/units';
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

const RESERVE_MIN = 0;
const RESERVE_MAX = 180;

export function PlannerSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();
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

      <SettingsSectionBlock title={t('settings.planner.newPlan')}>
        <SettingsChoiceRow
          title={t('settings.planner.class')}
          description={t('settings.planner.classDesc')}
          value={planner.defaultAircraftClass}
          options={CLASS_OPTIONS.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
          onChange={(defaultAircraftClass) => updatePlanner({ defaultAircraftClass })}
        />
        <SettingsToggleRow
          title={t('settings.planner.suggestProcedures')}
          description={t('settings.planner.suggestProceduresDesc')}
          checked={planner.suggestProcedures}
          onCheckedChange={(suggestProcedures) => updatePlanner({ suggestProcedures })}
        />
        <SettingsToggleRow
          title={t('settings.planner.suggestAlternate')}
          description={t('settings.planner.suggestAlternateDesc')}
          checked={planner.suggestAlternate}
          onCheckedChange={(suggestAlternate) => updatePlanner({ suggestAlternate })}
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
