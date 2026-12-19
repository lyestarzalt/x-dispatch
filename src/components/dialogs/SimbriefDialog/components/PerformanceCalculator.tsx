import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from '@/components/dialogs/FlightPlanBuilder/Field';
import { Section } from '@/components/dialogs/FlightPlanBuilder/Section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { aircraftForIcao } from '@/lib/simbrief/aircraft';
import {
  type PerformanceKind,
  type PerformanceOption,
  readPerformance,
} from '@/lib/simbrief/performanceCalc';
import { errorMessage } from '@/lib/utils/errors';
import { useNavigraphStatus } from '@/queries/useNavigraphQuery';
import { useSimbriefAircraft, useSimbriefPerformance } from '@/queries/useSimbriefQuery';
import type { SimBriefOFP } from '@/types/simbrief';
import { PerformanceResult } from './PerformanceResult';

const AUTO = '__auto__';
const RUNWAY_RE = /^\d{2}[LCR]?$/;

interface SideProps {
  /** Which calculator. */
  name: PerformanceKind;
  title: string;
  airport: string;
  aircraft: string;
  units: 'kgs' | 'lbs';
  unitLabel: string;
  runways: string[];
  plannedRunway: string;
  plannedWeight: string;
  flaps: string[];
  /** Thrust settings for a takeoff, brake settings for a landing. */
  settings: string[];
}

/** One calculator: the planned runway and weight to start from, changed and sent on a click. */
function CalculatorSide({
  name: kind,
  title,
  airport,
  aircraft,
  units,
  unitLabel,
  runways,
  plannedRunway,
  plannedWeight,
  flaps,
  settings,
}: SideProps) {
  const { t } = useTranslation();
  const calculate = useSimbriefPerformance();
  const summary = calculate.data ? readPerformance(kind, calculate.data) : null;
  const [runway, setRunway] = useState(plannedRunway);
  const [weight, setWeight] = useState(plannedWeight);
  const [flap, setFlap] = useState(AUTO);
  const [setting, setSetting] = useState(AUTO);
  const [surface, setSurface] = useState(AUTO);
  const weightNumber = Number(weight);
  const ready = RUNWAY_RE.test(runway) && Number.isInteger(weightNumber) && weightNumber > 0;
  const settingOption: PerformanceOption = kind === 'takeoff' ? 'thrust_setting' : 'brake_setting';

  // One click, one calculation; a failure is shown, never sent again.
  const run = () => {
    if (!ready || calculate.isPending) return;
    const options: Partial<Record<PerformanceOption, string>> = {};
    if (flap !== AUTO) options.flap_setting = flap;
    if (setting !== AUTO) options[settingOption] = setting;
    if (surface !== AUTO) options.surface_condition = surface;
    calculate.mutate({ kind, airport, runway, aircraft, weight: weightNumber, units, options });
  };

  const pick = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    choices: { value: string; label: string }[]
  ) => (
    <Field label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-9 font-mono">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>{t('simbriefDialog.desk.auto')}</SelectItem>
          {choices.map((c) => (
            <SelectItem key={c.value} value={c.value} className="font-mono">
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
  const surfaces = [
    { value: 'dry', label: t('simbriefDialog.calc.dry') },
    { value: 'wet', label: t('simbriefDialog.calc.wet') },
  ];
  const plain = (list: string[]) => list.map((value) => ({ value, label: value }));

  return (
    <div className="bg-card min-w-0 space-y-4 rounded-lg border p-4">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h4 className="truncate text-sm font-medium">{title}</h4>
        <Button size="xs" onClick={run} disabled={!ready || calculate.isPending}>
          {calculate.isPending && <Spinner />}
          <span className="truncate">
            {calculate.isPending
              ? t('simbriefDialog.calc.calculating')
              : t('simbriefDialog.calc.calculate')}
          </span>
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label={t('simbriefDialog.calc.runway')}>
          {runways.length > 0 ? (
            <Select value={runway} onValueChange={setRunway}>
              <SelectTrigger className="h-9 font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {runways.map((r) => (
                  <SelectItem key={r} value={r} className="font-mono">
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              value={runway}
              onChange={(e) => setRunway(e.target.value.toUpperCase())}
              maxLength={3}
              className="h-9 font-mono"
            />
          )}
        </Field>
        <Field label={t('simbriefDialog.calc.weight', { unit: unitLabel })}>
          <Input
            value={weight}
            onChange={(e) => setWeight(e.target.value.replace(/\D/g, ''))}
            inputMode="numeric"
            maxLength={7}
            className="h-9 font-mono"
          />
        </Field>
        {pick(t('simbriefDialog.calc.surface'), surface, setSurface, surfaces)}
        {flaps.length > 0 && pick(t('simbriefDialog.calc.flaps'), flap, setFlap, plain(flaps))}
        {settings.length > 0 &&
          pick(
            kind === 'takeoff' ? t('simbriefDialog.calc.thrust') : t('simbriefDialog.calc.brakes'),
            setting,
            setSetting,
            plain(settings)
          )}
      </div>
      {calculate.error && (
        <p className="text-destructive text-xs">
          {t('simbriefDialog.calc.failed', { reason: errorMessage(calculate.error) })}
        </p>
      )}
      {summary && <PerformanceResult summary={summary} />}
      {calculate.data && !summary && (
        <p className="text-muted-foreground text-xs">{t('simbriefDialog.calc.noResult')}</p>
      )}
    </div>
  );
}

/**
 * SimBrief's takeoff and landing calculators, started from this OFP's runway, weight and
 * aircraft: another runway, a wet surface or a different flap setting, worked out by SimBrief
 * with the latest METAR. Shown to a signed-in pilot only.
 */
export function PerformanceCalculator({ data }: { data: SimBriefOFP }) {
  const { t } = useTranslation();
  const { signedIn } = useNavigraphStatus();
  const { data: list } = useSimbriefAircraft(signedIn);
  const type = aircraftForIcao(list ?? [], data.aircraft.icao_code);
  const units = data.params.units === 'kgs' ? 'kgs' : 'lbs';
  const unitLabel = t(units === 'kgs' ? 'units.kg' : 'units.lbs');
  const whole = (value: string) => String(Math.round(Number(value) || 0) || '');
  const { tlr } = data;

  return (
    <Section title={t('simbriefDialog.calc.title')}>
      {signedIn ? (
        <>
          <p className="text-muted-foreground text-xs">{t('simbriefDialog.calc.hint')}</p>
          <div className="grid grid-cols-2 items-start gap-4">
            <CalculatorSide
              name="takeoff"
              title={t('simbriefDialog.calc.takeoff', { icao: data.origin.icao_code })}
              airport={data.origin.icao_code}
              aircraft={data.aircraft.icao_code}
              units={units}
              unitLabel={unitLabel}
              runways={tlr?.takeoff?.runway.map((r) => r.identifier) ?? []}
              plannedRunway={tlr?.takeoff?.conditions.planned_runway || data.origin.plan_rwy}
              plannedWeight={whole(data.weights.est_tow)}
              flaps={type?.takeoffFlaps ?? []}
              settings={type?.takeoffThrust ?? []}
            />
            <CalculatorSide
              name="landing"
              title={t('simbriefDialog.calc.landing', { icao: data.destination.icao_code })}
              airport={data.destination.icao_code}
              aircraft={data.aircraft.icao_code}
              units={units}
              unitLabel={unitLabel}
              runways={tlr?.landing?.runway.map((r) => r.identifier) ?? []}
              plannedRunway={tlr?.landing?.conditions.planned_runway || data.destination.plan_rwy}
              plannedWeight={whole(data.weights.est_ldw)}
              flaps={type?.landingFlaps ?? []}
              settings={type?.landingBrakes ?? []}
            />
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">{t('simbriefDialog.calc.needsSignIn')}</p>
      )}
    </Section>
  );
}
