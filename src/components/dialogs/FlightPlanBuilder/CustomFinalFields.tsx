import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { useUnits } from '@/hooks/useUnits';
import {
  CUSTOM_FINAL_DEFAULT,
  CUSTOM_FINAL_LIMITS,
  clampCustomFinal,
  customFinalCourse,
  customFinalSlope,
} from '@/lib/flightplan/builder/customApproach';
import type { CustomFinal } from '@/lib/flightplan/builder/types';
import { parseAltitudeInput, parseDistanceInput } from '@/lib/utils/units';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { RunwayEnd } from '@/types/fms';
import { Field } from './Field';

interface NumberFieldProps {
  label: string;
  /** The figure in the unit it is typed in. */
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
}

/** A number typed freely and taken on Enter or when the field is left. */
function NumberField({ label, value, min, max, step, onCommit }: NumberFieldProps) {
  const shown = String(Math.round(value * 10) / 10);
  // What is being typed; null while the field shows the figure it was given.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? shown;
  const commit = () => {
    const typed = Number(text.replace(',', '.'));
    if (draft !== null && text.trim() !== '' && Number.isFinite(typed)) onCommit(typed);
    setDraft(null);
  };
  return (
    <Field label={label}>
      <Input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        aria-label={label}
        className="h-9 px-2 font-mono text-xs tabular-nums"
      />
    </Field>
  );
}

interface CustomFinalFieldsProps {
  runwayEnd: RunwayEnd;
  value: CustomFinal | undefined;
}

/**
 * The three figures of a custom final under the approach picker: how far out it starts, how
 * high above the airport, and how far its course is turned from the runway heading. The line
 * below reads back the course flown and the descent angle they give.
 */
export function CustomFinalFields({ runwayEnd, value }: CustomFinalFieldsProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const distanceUnit = useSettingsStore((s) => s.map.units.distance);
  const altitudeUnit = useSettingsStore((s) => s.map.units.altitude);
  const setCustomFinal = usePlanBuilderStore((s) => s.setCustomFinal);
  const final = value ?? CUSTOM_FINAL_DEFAULT;
  const limits = CUSTOM_FINAL_LIMITS;
  const set = (change: Partial<CustomFinal>) =>
    setCustomFinal(clampCustomFinal({ ...final, ...change }));

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-3 gap-2">
        <NumberField
          label={t('planBuilder.customFinal.length', { unit: t(`units.${distanceUnit}`) })}
          value={units.distanceF(final.distanceNm)}
          min={units.distanceF(limits.distanceNm.min)}
          max={units.distanceF(limits.distanceNm.max)}
          step={limits.distanceNm.step}
          onCommit={(typed) => set({ distanceNm: parseDistanceInput(typed, distanceUnit) })}
        />
        <NumberField
          label={t('planBuilder.customFinal.height', { unit: t(`units.${altitudeUnit}`) })}
          value={units.altitudeF(final.heightFt)}
          min={units.altitudeF(limits.heightFt.min)}
          max={units.altitudeF(limits.heightFt.max)}
          step={limits.heightFt.step}
          onCommit={(typed) => set({ heightFt: parseAltitudeInput(typed, altitudeUnit) })}
        />
        <NumberField
          label={t('planBuilder.customFinal.offset')}
          value={final.offsetDeg}
          min={limits.offsetDeg.min}
          max={limits.offsetDeg.max}
          step={limits.offsetDeg.step}
          onCommit={(typed) => set({ offsetDeg: typed })}
        />
      </div>
      <p className="text-muted-foreground truncate text-xs">
        {t('planBuilder.customFinal.summary', {
          course: units.course(
            customFinalCourse(runwayEnd, final),
            runwayEnd.latitude,
            runwayEnd.longitude
          ),
          slope: customFinalSlope(final).toFixed(1),
        })}
      </p>
    </div>
  );
}
