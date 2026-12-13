import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { PlaneLanding, PlaneTakeoff } from 'lucide-react';
import { useUnits } from '@/hooks/useUnits';
import { CUSTOM_FINAL_NAME } from '@/lib/flightplan/builder/customApproach';
import { greatCircleNm } from '@/lib/flightplan/builder/geometry';
import { formatApproachName } from '@/lib/parsers/nav/approachName';
import { chartTitleTags } from '@/lib/parsers/nav/faaChartIndex';
import type { NauticalMiles } from '@/lib/utils/geomath';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { ResolvedProcedure } from '@/types/navigation';
import { AirportPicker } from './AirportPicker';
import { CustomFinalFields } from './CustomFinalFields';
import { EndpointLabel } from './EndpointLabel';
import { Field } from './Field';
import { ProcedureSelect } from './ProcedureSelect';
import { RunwaySelect } from './RunwaySelect';
import { WindHint } from './WindHint';

const FIELD_CLASS = 'h-9 w-full font-mono text-sm';

type Choice = Parameters<ReturnType<typeof usePlanBuilderStore.getState>['setProcedureChoice']>[1];

/**
 * A SID or STAR says what its chart title does (OBSTACLE, RNAV) in the picker; the chosen value
 * stays the raw identifier.
 */
function useChartLabel() {
  const { t } = useTranslation();
  return useCallback(
    (p: ResolvedProcedure) =>
      [p.name, ...chartTitleTags(p).map((tag) => `(${t(`procedures.${tag}`)})`)].join(' '),
    [t]
  );
}

interface DepartureSectionProps {
  airports: Airport[];
  sids: ResolvedProcedure[];
}

/** Departure airport, runway and SID. */
export function DepartureSection({ airports, sids }: DepartureSectionProps) {
  const { t } = useTranslation();
  const chartLabel = useChartLabel();
  const windHint = useSettingsStore((s) => s.planner.windRunwayHint);
  const departure = usePlanBuilderStore((s) => s.departure);
  const setDeparture = usePlanBuilderStore((s) => s.setDeparture);
  const setRunway = usePlanBuilderStore((s) => s.setRunway);
  const setProcedureChoice = usePlanBuilderStore((s) => s.setProcedureChoice);
  // Stable handler: ProcedureSelect is memoised, and an inline lambda would re-render
  // its hundred items on every planner render
  const onSidChange = useCallback(
    (choice: Choice) => setProcedureChoice('sid', choice),
    [setProcedureChoice]
  );
  return (
    <section className="border-border space-y-3 rounded-lg border p-3">
      <EndpointLabel icon={PlaneTakeoff}>{t('planBuilder.departure')}</EndpointLabel>
      <AirportPicker
        airports={airports}
        value={departure}
        placeholder={t('planBuilder.pickAirport')}
        onChange={setDeparture}
      />
      {departure && (
        <>
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
            <Field label={t('planBuilder.runway')}>
              <RunwaySelect
                icao={departure.icao}
                value={departure.runway}
                onChange={(rwy, end) => setRunway('departure', rwy, end)}
                className={FIELD_CLASS}
              />
            </Field>
            <Field label={t('planBuilder.sid')}>
              <ProcedureSelect
                procedures={sids}
                labelFor={chartLabel}
                runway={departure.runway}
                value={departure.sid}
                placeholder={t('planBuilder.noProcedure')}
                onChange={onSidChange}
                className={FIELD_CLASS}
              />
            </Field>
          </div>
          {windHint && (
            <WindHint
              icao={departure.icao}
              selected={departure.runway}
              onUse={(end) => setRunway('departure', end.name, end)}
            />
          )}
        </>
      )}
    </section>
  );
}

interface ArrivalSectionProps {
  airports: Airport[];
  stars: ResolvedProcedure[];
  approaches: ResolvedProcedure[];
}

/** Arrival airport, runway, STAR, approach and the alternate. */
export function ArrivalSection({ airports, stars, approaches }: ArrivalSectionProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const chartLabel = useChartLabel();
  const windHint = useSettingsStore((s) => s.planner.windRunwayHint);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const setArrival = usePlanBuilderStore((s) => s.setArrival);
  const alternate = usePlanBuilderStore((s) => s.alternate ?? null);
  const setAlternate = usePlanBuilderStore((s) => s.setAlternate);
  const setRunway = usePlanBuilderStore((s) => s.setRunway);
  const setProcedureChoice = usePlanBuilderStore((s) => s.setProcedureChoice);
  const onStarChange = useCallback(
    (choice: Choice) => setProcedureChoice('star', choice),
    [setProcedureChoice]
  );
  // The approach picker shows chart-style names; the chosen value stays the raw identifier.
  const approachLabel = useCallback(
    (p: ResolvedProcedure) =>
      p.custom
        ? t('planBuilder.customFinal.name')
        : formatApproachName(
            p.name,
            p.approachType,
            p.approachQualifier2,
            p.orLocalizer,
            p.helicopter
          ),
    [t]
  );
  const onApproachChange = useCallback(
    (choice: Choice) => setProcedureChoice('approach', choice),
    [setProcedureChoice]
  );
  return (
    <section className="border-border space-y-3 rounded-lg border p-3">
      <EndpointLabel icon={PlaneLanding}>{t('planBuilder.arrival')}</EndpointLabel>
      <AirportPicker
        airports={airports}
        value={arrival}
        placeholder={t('planBuilder.pickAirport')}
        onChange={setArrival}
      />
      {arrival && (
        <>
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)] gap-2">
            <Field label={t('planBuilder.runway')}>
              <RunwaySelect
                icao={arrival.icao}
                value={arrival.runway}
                onChange={(rwy, end) => setRunway('arrival', rwy, end)}
                className={FIELD_CLASS}
              />
            </Field>
            <Field label={t('planBuilder.star')}>
              <ProcedureSelect
                procedures={stars}
                labelFor={chartLabel}
                runway={arrival.runway}
                value={arrival.star}
                placeholder={t('planBuilder.noProcedure')}
                onChange={onStarChange}
                className={FIELD_CLASS}
              />
            </Field>
            <Field label={t('planBuilder.approach')}>
              <ProcedureSelect
                procedures={approaches}
                runway={arrival.runway}
                value={arrival.approach}
                placeholder={t('planBuilder.noProcedure')}
                onChange={onApproachChange}
                className={FIELD_CLASS}
                labelFor={approachLabel}
              />
            </Field>
          </div>
          {arrival.approach?.name === CUSTOM_FINAL_NAME && arrival.runwayEnd && (
            <CustomFinalFields runwayEnd={arrival.runwayEnd} value={arrival.customFinal} />
          )}
          {windHint && (
            <WindHint
              icao={arrival.icao}
              selected={arrival.runway}
              onUse={(end) => setRunway('arrival', end.name, end)}
            />
          )}
          <Field
            label={
              alternate
                ? t('planBuilder.alternateAt', {
                    value: units.distance(greatCircleNm(arrival, alternate) as NauticalMiles),
                  })
                : t('planBuilder.alternate')
            }
          >
            <AirportPicker
              airports={airports}
              value={alternate}
              placeholder={t('planBuilder.noAlternate')}
              onChange={setAlternate}
            />
          </Field>
        </>
      )}
    </section>
  );
}
