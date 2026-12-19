import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { Field } from '@/components/dialogs/FlightPlanBuilder/Field';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { SimbriefAircraft } from '@/lib/simbrief/aircraft';
import type { DispatchField } from '@/lib/simbrief/dispatchDraft';
import type { DispatchOption } from '@/lib/simbrief/dispatchOptions';
import { cn } from '@/lib/utils/helpers';
import { useSimbriefLayouts } from '@/queries/useSimbriefQuery';
import { useSimbriefDispatchStore } from '@/stores/simbriefDispatchStore';

const AUTO = '__auto__';
/** Shown with the flight itself, so they do not count as "more". */
const IDENTITY: DispatchOption[] = ['airline', 'fltnum', 'callsign', 'reg'];
const RESERVE_MINUTES = ['30', '45', '60'];
const FLIGHT_RULES = ['i', 'v', 'y', 'z'] as const;
const FLIGHT_TYPES = ['s', 'n', 'g', 'm', 'x'] as const;
const FAA_RULE = { value: 'faa', label: 'FAA' };

interface Choice {
  value: string;
  label: string;
}

interface OptionInputProps {
  /** SimBrief's parameter. */
  name: DispatchOption;
  label: string;
  flagged: ReadonlySet<DispatchField>;
  placeholder?: string;
  /** Digits only, as for weights and minutes. */
  digits?: boolean;
  maxLength: number;
  className?: string;
}

/** A typed optional input: capitals, empty hands the choice back to SimBrief. */
export function OptionInput({
  name: option,
  label,
  flagged,
  placeholder,
  digits,
  maxLength,
  className,
}: OptionInputProps) {
  const { t } = useTranslation();
  const value = useSimbriefDispatchStore((s) => s.draft.options[option] ?? '');
  const setOption = useSimbriefDispatchStore((s) => s.setOption);
  return (
    <Field label={label}>
      <Input
        value={value}
        onChange={(e) =>
          setOption(
            option,
            digits ? e.target.value.replace(/\D/g, '') : e.target.value.toUpperCase()
          )
        }
        placeholder={placeholder ?? t('simbriefDialog.desk.auto')}
        inputMode={digits ? 'numeric' : undefined}
        maxLength={maxLength}
        spellCheck={false}
        className={cn('h-9 font-mono', flagged.has(option) && 'border-destructive', className)}
      />
    </Field>
  );
}

function OptionSelect({
  name: option,
  label,
  choices,
  autoLabel,
  mono,
}: {
  name: DispatchOption;
  label: string;
  choices: Choice[];
  autoLabel?: string;
  mono?: boolean;
}) {
  const { t } = useTranslation();
  const value = useSimbriefDispatchStore((s) => s.draft.options[option] ?? '');
  const setOption = useSimbriefDispatchStore((s) => s.setOption);
  const known = choices.some((c) => c.value === value);
  return (
    <Field label={label}>
      <Select
        value={known ? value : AUTO}
        onValueChange={(next) => setOption(option, next === AUTO ? '' : next)}
      >
        <SelectTrigger className={cn('h-9', mono && 'font-mono')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>{autoLabel ?? t('simbriefDialog.desk.auto')}</SelectItem>
          {choices.map((c) => (
            <SelectItem key={c.value} value={c.value} className={cn(mono && 'font-mono')}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** A part of the briefing package SimBrief includes unless it is switched off. */
function OptionSwitch({ name: option, label }: { name: DispatchOption; label: string }) {
  const off = useSimbriefDispatchStore((s) => s.draft.options[option] === '0');
  const setOption = useSimbriefDispatchStore((s) => s.setOption);
  return (
    <label className="flex min-w-0 cursor-pointer items-center gap-2.5 text-sm">
      <Switch checked={!off} onCheckedChange={(on) => setOption(option, on ? '' : '0')} />
      <span className="min-w-0 truncate">{label}</span>
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h4 className="text-foreground truncate text-sm font-medium">{title}</h4>
      {children}
    </div>
  );
}

interface MoreOptionsProps {
  aircraft: SimbriefAircraft | undefined;
  weightUnit: 'kg' | 'lbs';
  flagged: ReadonlySet<DispatchField>;
}

/**
 * Everything else a SimBrief generation takes, folded away: fuel policy, taxi times, climb
 * and descent profiles, flight rules, what goes into the briefing, crew and remarks. Each
 * one left alone is SimBrief's own default.
 */
export function MoreOptions({ aircraft, weightUnit, flagged }: MoreOptionsProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const options = useSimbriefDispatchStore((s) => s.draft.options);
  const { data: layouts = [] } = useSimbriefLayouts(open);
  const changed = Object.keys(options).filter(
    (key) => !IDENTITY.includes(key as DispatchOption)
  ).length;
  const unit = t(`units.${weightUnit}`);
  const minutes = (count: number) => t('simbriefDialog.desk.opt.minutesValue', { count });
  const profileChoices = (list: string[]): Choice[] => list.map((p) => ({ value: p, label: p }));

  const contingency: Choice[] = [
    { value: '0', label: t('simbriefDialog.desk.opt.none') },
    { value: '0.03', label: t('simbriefDialog.desk.opt.percentOfBurn', { value: 3 }) },
    { value: '0.05', label: t('simbriefDialog.desk.opt.percentOfBurn', { value: 5 }) },
    {
      value: '0.05/15',
      label: t('simbriefDialog.desk.opt.percentOrMinutes', { value: 5, count: 15 }),
    },
    { value: '15', label: minutes(15) },
    { value: '20', label: minutes(20) },
  ];
  const reserve: Choice[] = [
    ...RESERVE_MINUTES.map((m) => ({ value: m, label: minutes(Number(m)) })),
    FAA_RULE,
  ];
  const maps: Choice[] = [
    { value: '-1', label: t('simbriefDialog.desk.opt.none') },
    { value: '0', label: t('simbriefDialog.desk.opt.mapsSimple') },
    { value: '0.5', label: t('simbriefDialog.desk.opt.mapsDetailed') },
    { value: '1', label: t('simbriefDialog.desk.opt.mapsFull') },
  ];

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group border-border hover:text-foreground text-muted-foreground flex w-full items-center gap-2 border-b pb-1 text-xs tracking-wider uppercase transition-colors">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-90" />
        <span className="min-w-0 truncate">{t('simbriefDialog.desk.opt.more')}</span>
        {changed > 0 && (
          <Badge variant="secondary" className="text-2xs ml-1 shrink-0 font-mono">
            {changed}
          </Badge>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-6 pt-4">
        <Group title={t('simbriefDialog.desk.opt.fuel')}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <OptionSelect
              name="contpct"
              label={t('simbriefDialog.desk.opt.contpct')}
              choices={contingency}
            />
            <OptionSelect
              name="resvrule"
              label={t('simbriefDialog.desk.opt.resvrule')}
              choices={reserve}
            />
            <OptionInput
              name="addedfuel"
              label={t('simbriefDialog.desk.opt.addedfuel', { unit })}
              flagged={flagged}
              placeholder="0"
              digits
              maxLength={7}
            />
            <OptionInput
              name="tankering"
              label={t('simbriefDialog.desk.opt.tankering', { unit })}
              flagged={flagged}
              placeholder="0"
              digits
              maxLength={7}
            />
            <OptionInput
              name="taxifuel"
              label={t('simbriefDialog.desk.opt.taxifuel', { unit })}
              flagged={flagged}
              digits
              maxLength={7}
            />
            <OptionInput
              name="minfod"
              label={t('simbriefDialog.desk.opt.minfod', { unit })}
              flagged={flagged}
              digits
              maxLength={7}
            />
            <OptionInput
              name="fuelfactor"
              label={t('simbriefDialog.desk.opt.fuelfactor')}
              flagged={flagged}
              placeholder="1.00"
              maxLength={4}
            />
            <OptionInput
              name="manualzfw"
              label={t('simbriefDialog.desk.opt.manualzfw', { unit })}
              flagged={flagged}
              digits
              maxLength={7}
            />
            <OptionInput
              name="taxiout"
              label={t('simbriefDialog.desk.opt.taxiout')}
              flagged={flagged}
              digits
              maxLength={3}
            />
            <OptionInput
              name="taxiin"
              label={t('simbriefDialog.desk.opt.taxiin')}
              flagged={flagged}
              digits
              maxLength={3}
            />
          </div>
        </Group>

        <Group title={t('simbriefDialog.desk.opt.profiles')}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {aircraft && aircraft.climbProfiles.length > 1 && (
              <OptionSelect
                name="climb"
                label={t('simbriefDialog.desk.opt.climb')}
                choices={profileChoices(aircraft.climbProfiles)}
                mono
              />
            )}
            {aircraft && aircraft.descentProfiles.length > 1 && (
              <OptionSelect
                name="descent"
                label={t('simbriefDialog.desk.opt.descent')}
                choices={profileChoices(aircraft.descentProfiles)}
                mono
              />
            )}
            <OptionSelect
              name="flightrules"
              label={t('simbriefDialog.desk.opt.flightrules')}
              choices={FLIGHT_RULES.map((r) => ({
                value: r,
                label: t(`simbriefDialog.desk.opt.rules.${r}`),
              }))}
            />
            <OptionSelect
              name="flighttype"
              label={t('simbriefDialog.desk.opt.flighttype')}
              choices={FLIGHT_TYPES.map((f) => ({
                value: f,
                label: t(`simbriefDialog.desk.opt.types.${f}`),
              }))}
            />
            <OptionSelect
              name="find_sidstar"
              label={t('simbriefDialog.desk.opt.findSidStar')}
              choices={[
                { value: 'R', label: t('simbriefDialog.desk.opt.rnav') },
                { value: 'C', label: t('simbriefDialog.desk.opt.conventional') },
              ]}
            />
          </div>
        </Group>

        <Group title={t('simbriefDialog.desk.opt.package')}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <OptionSelect
              name="planformat"
              label={t('simbriefDialog.desk.opt.planformat')}
              choices={layouts.map((l) => ({ value: l.id, label: l.name }))}
            />
            <OptionSelect name="maps" label={t('simbriefDialog.desk.opt.maps')} choices={maps} />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
            <OptionSwitch name="stepclimbs" label={t('simbriefDialog.desk.opt.stepclimbs')} />
            <OptionSwitch name="tlr" label={t('simbriefDialog.desk.opt.tlr')} />
            <OptionSwitch name="etops" label={t('simbriefDialog.desk.opt.etops')} />
            <OptionSwitch name="notams" label={t('simbriefDialog.desk.opt.notams')} />
            <OptionSwitch name="firnot" label={t('simbriefDialog.desk.opt.firnot')} />
          </div>
        </Group>

        <Group title={t('simbriefDialog.desk.opt.crew')}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <OptionInput
              name="cpt"
              label={t('simbriefDialog.desk.opt.cpt')}
              flagged={flagged}
              maxLength={40}
            />
            <div className="col-span-2 min-w-0">
              <OptionInput
                name="manualrmk"
                label={t('simbriefDialog.desk.opt.manualrmk')}
                flagged={flagged}
                placeholder=""
                maxLength={200}
              />
            </div>
          </div>
        </Group>
      </CollapsibleContent>
    </Collapsible>
  );
}
