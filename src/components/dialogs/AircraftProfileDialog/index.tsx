import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { IcaoCode } from '@/components/ui/icao-code';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { builtinProfile } from '@/lib/performance/builtin';
import {
  type FormUnits,
  type ProfileForm,
  type ProfileFormError,
  STAGE_KEYS,
  type StageKey,
  formFromProfile,
  profileFromForm,
} from '@/lib/performance/profileForm';
import type { AircraftPerformance, FuelType } from '@/lib/performance/types';
import {
  type PerformanceImportError,
  useExportPerformanceFile,
  useImportPerformanceFile,
} from '@/queries/usePerformanceFiles';
import { usePerformanceStore } from '@/stores/performanceStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Pounds } from '@/types/units';

export interface AircraftProfileTarget {
  /** ICAO type; empty for a profile of a type still to be typed. */
  aircraftType: string;
  name: string;
  /** The `.acf` tank size, to start a new profile with. */
  usableFuelLbs: Pounds | null;
  /** The fuel a new profile starts with; avgas when unknown. */
  fuelType?: FuelType;
}

interface AircraftProfileDialogProps {
  target: AircraftProfileTarget | null;
  onOpenChange: (open: boolean) => void;
}

type Note =
  | { kind: 'form'; error: ProfileFormError }
  | { kind: 'import'; error: PerformanceImportError; field?: string }
  | { kind: 'imported'; fileName: string }
  | { kind: 'exported'; path: string };

/**
 * The figures the planner flies an aircraft type with: speed, vertical speed and fuel flow per
 * stage, the tanks and the taxi fuel. Starts from the pilot's own profile, else the built-in
 * one, else empty; a `.lnmperf` file fills it in, and Export writes one.
 */
export function AircraftProfileDialog({ target, onOpenChange }: AircraftProfileDialogProps) {
  const { t } = useTranslation();
  const unitPrefs = useSettingsStore((s) => s.map.units);
  const units: FormUnits = {
    weight: unitPrefs.weight,
    speed: unitPrefs.speed,
    verticalSpeed: unitPrefs.verticalSpeed,
  };
  const pilotProfiles = usePerformanceStore((s) => s.profiles);
  const saveProfile = usePerformanceStore((s) => s.saveProfile);
  const removeProfile = usePerformanceStore((s) => s.removeProfile);
  const importFile = useImportPerformanceFile();
  const exportFile = useExportPerformanceFile();

  const icao = target?.aircraftType.trim().toUpperCase() ?? '';
  const own = icao ? pilotProfiles[icao]?.profile : undefined;
  const builtin = icao ? builtinProfile(icao) : undefined;
  const [base, setBase] = useState<AircraftPerformance | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  useEffect(() => {
    if (!target) return;
    // Each opening starts from what the type flies with now.
    const start = own ?? builtin?.profile ?? null;
    /* eslint-disable react-hooks/set-state-in-effect */
    setBase(start);
    setForm(
      formFromProfile(
        start,
        {
          aircraftType: icao,
          name: target.name,
          usableFuelLbs: target.usableFuelLbs,
          fuelType: target.fuelType ?? 'avgas',
        },
        units
      )
    );
    setNote(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Only a new target resets the fields; store and unit changes mid-edit do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  if (!target || !form) return null;

  const set = (patch: Partial<ProfileForm>) => setForm({ ...form, ...patch });
  const setStage = (stage: StageKey, field: keyof ProfileForm[StageKey], value: string) =>
    setForm({ ...form, [stage]: { ...form[stage], [field]: value } });

  const handleImport = async () => {
    const result = await importFile.mutateAsync();
    if (!result) return;
    if (!result.ok) {
      setNote({ kind: 'import', error: result.error, field: result.field });
      return;
    }
    setBase(result.profile);
    setForm(
      formFromProfile(
        result.profile,
        {
          aircraftType: icao,
          name: target.name,
          usableFuelLbs: null,
          fuelType: target.fuelType ?? 'avgas',
        },
        units
      )
    );
    setNote({ kind: 'imported', fileName: result.fileName });
  };
  const read = () => {
    const result = profileFromForm(form, units, base);
    if (!result.ok) setNote({ kind: 'form', error: result.error });
    return result.ok ? result.profile : null;
  };
  const handleExport = async () => {
    const profile = read();
    if (!profile) return;
    const path = await exportFile.mutateAsync(profile);
    if (path) setNote({ kind: 'exported', path });
  };
  const handleSave = () => {
    const profile = read();
    if (!profile) return;
    saveProfile(profile);
    onOpenChange(false);
  };
  const handleRemove = () => {
    removeProfile(icao);
    onOpenChange(false);
  };

  const unit = {
    weight: t(`units.${units.weight}`),
    speed: t(`units.${units.speed}`),
    verticalSpeed: t(`units.${units.verticalSpeed}`),
  };
  const noteText =
    note === null
      ? null
      : note.kind === 'form'
        ? t(`profileEditor.errors.${note.error}`)
        : note.kind === 'import'
          ? t(`profileEditor.importErrors.${note.error}`, { field: note.field ?? '' })
          : note.kind === 'imported'
            ? t('profileEditor.imported', { file: note.fileName })
            : t('profileEditor.exported', { path: note.path });
  const noteIsError = note?.kind === 'form' || note?.kind === 'import';

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {own || builtin ? t('profileEditor.titleEdit') : t('profileEditor.titleNew')}
          </DialogTitle>
          <DialogDescription>{t('profileEditor.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="profile-type">{t('profileEditor.type')}</Label>
              {icao ? (
                // A profile opened for an aircraft keeps its type.
                <IcaoCode id="profile-type" className="flex h-9 items-center text-base">
                  {icao}
                </IcaoCode>
              ) : (
                <Input
                  id="profile-type"
                  value={form.aircraftType}
                  onChange={(e) => set({ aircraftType: e.target.value })}
                  className="font-mono uppercase"
                  maxLength={4}
                  autoFocus
                />
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="profile-name">{t('profileEditor.name')}</Label>
              <Input
                id="profile-name"
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                maxLength={64}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 items-end gap-3">
            <div className="space-y-1.5">
              <Label>{t('profileEditor.fuelType')}</Label>
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                className="justify-start"
                value={form.fuelType}
                onValueChange={(v) => v && set({ fuelType: v as FuelType })}
              >
                <ToggleGroupItem value="jet">{t('profileEditor.jet')}</ToggleGroupItem>
                <ToggleGroupItem value="avgas">{t('profileEditor.avgas')}</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <NumberField
              id="profile-usable"
              label={t('profileEditor.usableFuel')}
              unit={unit.weight}
              value={form.usableFuel}
              onChange={(usableFuel) => set({ usableFuel })}
            />
            <NumberField
              id="profile-taxi"
              label={t('profileEditor.taxiFuel')}
              unit={unit.weight}
              value={form.taxiFuel}
              onChange={(taxiFuel) => set({ taxiFuel })}
            />
          </div>

          <div className="grid grid-cols-[5.5rem_repeat(3,minmax(0,1fr))] items-center gap-x-3 gap-y-2">
            <span />
            <span className="xp-label truncate">
              {t('profileEditor.speed', { unit: unit.speed })}
            </span>
            <span className="xp-label truncate">
              {t('profileEditor.verticalSpeed', { unit: unit.verticalSpeed })}
            </span>
            <span className="xp-label truncate">
              {t('profileEditor.fuelFlow', { unit: unit.weight })}
            </span>
            {STAGE_KEYS.map((stage) => (
              <StageRow
                key={stage}
                label={t(`planBuilder.fuelPlan.${stage}`)}
                columns={{
                  speed: t('profileEditor.speed', { unit: unit.speed }),
                  verticalSpeed: t('profileEditor.verticalSpeed', { unit: unit.verticalSpeed }),
                  fuelFlow: t('profileEditor.fuelFlow', { unit: unit.weight }),
                }}
                fields={form[stage]}
                level={stage === 'cruise'}
                onChange={(field, value) => setStage(stage, field, value)}
              />
            ))}
          </div>

          {noteText && (
            <p
              className={noteIsError ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'}
            >
              {noteText}
            </p>
          )}
        </div>

        <DialogFooter className="sm:justify-between">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void handleImport()}>
              <Upload className="h-3.5 w-3.5" />
              {t('profileEditor.import')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleExport()}>
              <Download className="h-3.5 w-3.5" />
              {t('profileEditor.export')}
            </Button>
            {own && (
              <Button variant="ghost" size="sm" onClick={handleRemove}>
                {builtin ? t('profileEditor.useBuiltin') : t('profileEditor.delete')}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSave}>{t('common.save')}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NumberField({
  id,
  label,
  unit,
  value,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className="block truncate">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="pr-10 font-mono text-sm"
        />
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs">
          {unit}
        </span>
      </div>
    </div>
  );
}

type StageField = 'speed' | 'verticalSpeed' | 'fuelFlow';
/** The columns of a stage row, left to right. */
const STAGE_FIELDS: readonly StageField[] = ['speed', 'verticalSpeed', 'fuelFlow'];

function StageRow({
  label,
  columns,
  fields,
  level,
  onChange,
}: {
  label: string;
  /** Column headings, to name each field to a screen reader. */
  columns: Record<StageField, string>;
  fields: Record<StageField, string>;
  /** Cruise is level: it has no vertical speed. */
  level: boolean;
  onChange: (field: StageField, value: string) => void;
}) {
  return (
    <>
      <span className="xp-label truncate">{label}</span>
      {STAGE_FIELDS.map((field) =>
        level && field === 'verticalSpeed' ? (
          <span key={field} className="text-muted-foreground text-center text-sm">
            —
          </span>
        ) : (
          <Input
            key={field}
            aria-label={`${label}: ${columns[field]}`}
            inputMode="decimal"
            value={fields[field]}
            onChange={(e) => onChange(field, e.target.value)}
            className="font-mono text-sm"
          />
        )
      )}
    </>
  );
}
