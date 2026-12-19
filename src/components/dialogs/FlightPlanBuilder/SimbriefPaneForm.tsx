import { useTranslation } from 'react-i18next';
import { Plane } from 'lucide-react';
import { DeskSlider } from '@/components/dialogs/SimbriefDialog/components/DeskSlider';
import {
  MoreOptions,
  OptionInput,
} from '@/components/dialogs/SimbriefDialog/components/MoreOptions';
import { SimbriefAircraftPicker } from '@/components/dialogs/SimbriefDialog/components/SimbriefAircraftPicker';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useUnits } from '@/hooks/useUnits';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import type { SimbriefAircraft, SimbriefAirframe } from '@/lib/simbrief/aircraft';
import type { DispatchField } from '@/lib/simbrief/dispatchDraft';
import { cn } from '@/lib/utils/helpers';
import { useAirportsListQuery } from '@/queries/useAirportsListQuery';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSimbriefDispatchStore } from '@/stores/simbriefDispatchStore';
import { AirportPicker } from './AirportPicker';
import { Field } from './Field';
import { Section } from './Section';

const DEFAULT_AIRFRAME = '__default__';

interface SimbriefPaneFormProps {
  /** SimBrief's aircraft list; undefined while it loads. */
  aircraftList: SimbriefAircraft[] | undefined;
  aircraftUnavailable: boolean;
  aircraft: SimbriefAircraft | undefined;
  /** The airframes offered for the picked type: the pilot's own, then the shared ones. */
  airframes: SimbriefAirframe[];
  airframe: SimbriefAirframe | undefined;
  /** Fields to mark: filled in but not sendable, or required and shown as missing. */
  flagged: ReadonlySet<DispatchField>;
  weightUnit: 'kg' | 'lbs';
}

/**
 * What SimBrief needs. The two airports can be picked here and are the planner's own, so the
 * map and the plan follow; runways, route, level and takeoff time are read from the planner
 * and shown. The pilot adds the aircraft and the load, and everything left alone is SimBrief's
 * own choice, the route included when the plan has none.
 */
export function SimbriefPaneForm({
  aircraftList,
  aircraftUnavailable,
  aircraft,
  airframes,
  airframe,
  flagged,
  weightUnit,
}: SimbriefPaneFormProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const draft = useSimbriefDispatchStore((s) => s.draft);
  const setField = useSimbriefDispatchStore((s) => s.setField);
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const setDeparture = usePlanBuilderStore((s) => s.setDeparture);
  const setArrival = usePlanBuilderStore((s) => s.setArrival);
  const { data: airports = [] } = useAirportsListQuery();
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);

  const auto = t('simbriefDialog.desk.auto');
  const legNm = departure && arrival ? greatCircleNm(departure, arrival) : 0;
  const takeoff = draft.departure ? t('planBuilder.simbrief.utc', { time: draft.departure }) : auto;
  const seats = airframe?.maxPassengers || aircraft?.maxPassengers || 0;
  const own = airframes.filter((a) => a.own);
  const shared = airframes.filter((a) => !a.own);
  const number = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
  const passengers = number(draft.passengers);
  const costIndex = number(draft.costIndex);
  const profile =
    aircraft && aircraft.cruiseProfiles.includes(draft.cruiseProfile)
      ? draft.cruiseProfile
      : (aircraft?.defaultCruise ?? '');
  const usesCostIndex = !!aircraft && aircraft.maxCostIndex > 0 && profile === 'CI';
  const typeFlagged = flagged.has('aircraftId');
  const passengersFlagged = flagged.has('passengers');
  const costIndexFlagged = flagged.has('costIndex');
  const cargoFlagged = flagged.has('cargo');
  const originFlagged = flagged.has('origin');
  const destinationFlagged = flagged.has('destination');
  const runways = [draft.originRunway, draft.destinationRunway];

  return (
    <div className="space-y-5 p-4">
      {/* The flight: the planner's airports, picked here or there. */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('simbriefDialog.desk.from')}>
            <div className={cn('rounded-lg', originFlagged && 'ring-destructive ring-1')}>
              <AirportPicker
                airports={airports}
                value={departure}
                placeholder={t('planBuilder.departure')}
                onChange={setDeparture}
              />
            </div>
          </Field>
          <Field label={t('simbriefDialog.desk.to')}>
            <div className={cn('rounded-lg', destinationFlagged && 'ring-destructive ring-1')}>
              <AirportPicker
                airports={airports}
                value={arrival}
                placeholder={t('planBuilder.arrival')}
                onChange={setArrival}
              />
            </div>
          </Field>
        </div>
        {legNm > 0 && (
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-muted-foreground w-10 shrink-0 font-mono text-sm">
              {runways[0]}
            </span>
            <span className="bg-border h-px flex-1" />
            <Plane className="text-primary h-4 w-4 shrink-0 rotate-45" />
            <span className="xp-value shrink-0">{units.distance(legNm, 0)}</span>
            <span className="bg-border h-px flex-1" />
            <span className="text-muted-foreground w-10 shrink-0 text-right font-mono text-sm">
              {runways[1]}
            </span>
          </div>
        )}
        <dl className="grid grid-cols-3 gap-3">
          <Fact
            label={t('simbriefDialog.desk.level')}
            value={cruiseAltitudeFt ? formatLevel(cruiseAltitudeFt) : auto}
          />
          <Fact label={t('planBuilder.takeoff.label')} value={takeoff} />
          <Fact label={t('simbriefDialog.desk.alternate')} value={draft.alternate || auto} />
        </dl>
        <p className="text-muted-foreground line-clamp-3 font-mono text-xs break-words">
          {draft.route || t('planBuilder.simbrief.routeAuto')}
        </p>
      </div>

      <Section title={t('simbriefDialog.desk.aircraft')}>
        <SimbriefAircraftPicker
          aircraft={aircraftList}
          value={aircraft}
          unavailable={aircraftUnavailable}
          invalid={typeFlagged}
          onChange={(picked) => {
            setField('aircraftId', picked.id);
            setField('airframeId', '');
          }}
        />
        <Field label={t('simbriefDialog.desk.airframe')}>
          <Select
            value={airframe?.id ?? DEFAULT_AIRFRAME}
            onValueChange={(id) => setField('airframeId', id === DEFAULT_AIRFRAME ? '' : id)}
            disabled={!aircraft}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_AIRFRAME}>
                {t('simbriefDialog.desk.airframeDefault')}
              </SelectItem>
              {own.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{t('simbriefDialog.desk.airframeOwn')}</SelectLabel>
                  {own.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {airframeLabel(a)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {shared.length > 0 && (
                <SelectGroup>
                  <SelectLabel>{t('simbriefDialog.desk.airframeShared')}</SelectLabel>
                  {shared.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {airframeLabel(a)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </Field>
        {aircraft && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
            <Fact
              label={t('simbriefDialog.desk.engines')}
              value={airframe?.engines || aircraft.engines || '—'}
            />
            <Fact label={t('simbriefDialog.desk.seats')} value={seats > 0 ? String(seats) : '—'} />
            <Fact label={t('simbriefDialog.desk.mtow')} value={units.weight(aircraft.mtowLbs)} />
            <Fact
              label={t('simbriefDialog.desk.ceiling')}
              value={aircraft.ceilingFt > 0 ? formatLevel(aircraft.ceilingFt) : '—'}
            />
          </dl>
        )}
      </Section>

      <Section title={t('planBuilder.simbrief.load')}>
        <DeskSlider
          label={t('simbriefDialog.desk.passengers')}
          value={passengers}
          min={0}
          max={Math.max(seats, 1)}
          step={1}
          rest={Math.round(seats * 0.8)}
          format={String}
          autoLabel={auto}
          note={seats > 0 ? t('simbriefDialog.desk.ofSeats', { seats }) : undefined}
          invalid={passengersFlagged}
          disabled={seats === 0}
          onChange={(count) => setField('passengers', count === null ? '' : String(count))}
        />
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-4">
          <Field label={t('simbriefDialog.desk.cargo', { unit: t(`units.${weightUnit}`) })}>
            <Input
              value={draft.cargo}
              onChange={(e) => setField('cargo', e.target.value.replace(/\D/g, ''))}
              placeholder="0"
              inputMode="numeric"
              maxLength={7}
              className={cn('h-9 font-mono', cargoFlagged && 'border-destructive')}
            />
          </Field>
          <Field label={t('simbriefDialog.desk.profile')}>
            {aircraft && aircraft.cruiseProfiles.length > 0 ? (
              <ToggleGroup
                type="single"
                variant="subtle"
                size="xs"
                value={profile}
                onValueChange={(next) =>
                  next && setField('cruiseProfile', next === aircraft.defaultCruise ? '' : next)
                }
                className="flex-wrap justify-start gap-1.5"
              >
                {aircraft.cruiseProfiles.map((p) => (
                  <ToggleGroupItem key={p} value={p} className="font-mono">
                    {p}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : (
              <p className="text-muted-foreground flex h-9 items-center text-sm">{auto}</p>
            )}
          </Field>
        </div>
        {usesCostIndex && aircraft && (
          <DeskSlider
            label={t('simbriefDialog.desk.costIndex')}
            value={costIndex}
            min={0}
            max={aircraft.maxCostIndex}
            step={1}
            rest={Math.round(aircraft.maxCostIndex / 4)}
            format={String}
            autoLabel={auto}
            invalid={costIndexFlagged}
            onChange={(value) => setField('costIndex', value === null ? '' : String(value))}
          />
        )}
      </Section>

      <Section title={t('planBuilder.simbrief.identity')}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <OptionInput
            name="callsign"
            label={t('simbriefDialog.desk.opt.callsign')}
            flagged={flagged}
            maxLength={8}
          />
          <OptionInput
            name="reg"
            label={t('simbriefDialog.desk.opt.reg')}
            flagged={flagged}
            maxLength={8}
          />
          <OptionInput
            name="airline"
            label={t('simbriefDialog.desk.opt.airline')}
            flagged={flagged}
            maxLength={3}
          />
          <OptionInput
            name="fltnum"
            label={t('simbriefDialog.desk.opt.fltnum')}
            flagged={flagged}
            maxLength={5}
          />
        </div>
      </Section>

      <MoreOptions aircraft={aircraft} weightUnit={weightUnit} flagged={flagged} />
    </div>
  );
}

/** "ToLiss (X-Plane) - CFM56-5B4", or the name and registration when there is no note. */
function airframeLabel(airframe: SimbriefAirframe): string {
  const note = airframe.comments.replace(/\s*\[credit:[^\]]*\]/i, '').trim();
  return [note || airframe.name, airframe.registration].filter(Boolean).join(', ');
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-muted-foreground truncate text-xs">{label}</dt>
      <dd className="xp-value truncate">{value}</dd>
    </div>
  );
}
