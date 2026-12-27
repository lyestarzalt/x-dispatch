import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft } from 'lucide-react';
import { NavigraphSignInDialog } from '@/components/dialogs/NavigraphSignInDialog';
import { DISPATCH_FIELD_LABELS } from '@/components/dialogs/SimbriefDialog/components/fieldLabels';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { usePageHide } from '@/hooks/usePageHide';
import { usePlannerDispatchDraft } from '@/hooks/usePlannerDispatchDraft';
import { type SimbriefPaneVisit, simbriefPaneSummary } from '@/lib/analytics/simbriefPane';
import { aircraftForIcao, airframesFor } from '@/lib/simbrief/aircraft';
import {
  type DispatchField,
  EMPTY_DISPATCH_DRAFT,
  requestFromDraft,
} from '@/lib/simbrief/dispatchDraft';
import { describeSimbriefError } from '@/lib/simbrief/fetchError';
import { unknownAirportFields, unknownAirportIn } from '@/lib/simbrief/unknownAirport';
import { trackEvent } from '@/queries';
import { useNavigraphStatus } from '@/queries/useNavigraphQuery';
import {
  useGenerateOfp,
  useSimbriefAircraft,
  useSimbriefUserAirframes,
} from '@/queries/useSimbriefQuery';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSimbriefDispatchStore } from '@/stores/simbriefDispatchStore';
import type { SimBriefOFP } from '@/types/simbrief';
import type { Milliseconds } from '@/types/units';
import { SimbriefPaneForm } from './SimbriefPaneForm';
import { SimbriefPaneResult } from './SimbriefPaneResult';

/** The moment of a click, read outside the component so rendering stays pure. */
const clickTime = (): Milliseconds => Date.now();

/**
 * SimBrief inside the planner: the plan as it stands, the aircraft and load SimBrief needs,
 * and Create OFP. The answer carries the whole OFP, so its route goes on the map at once and
 * the pane turns into its summary. Nothing is sent from anywhere but the button here.
 */
export function SimbriefPane() {
  const { t } = useTranslation();
  const close = usePlanBuilderStore((s) => s.setSimbriefPane);
  const loadFromSimbrief = useFlightPlanStore((s) => s.loadFromSimbrief);
  const openSimbriefDialog = useFlightPlanStore((s) => s.openSimbriefDialog);
  const { signedIn, username } = useNavigraphStatus();
  const weightUnit = useSettingsStore((s) => s.map.units.weight);
  const draft = useSimbriefDispatchStore((s) => s.draft);
  const fillFromPlanner = useSimbriefDispatchStore((s) => s.fillFromPlanner);
  const refusedAirports = useSimbriefDispatchStore((s) => s.refusedAirports);
  const addRefusedAirport = useSimbriefDispatchStore((s) => s.addRefusedAirport);
  const plannerDraft = usePlannerDispatchDraft();
  const departureIcao = usePlanBuilderStore((s) => s.departure?.icao ?? '');
  const arrivalIcao = usePlanBuilderStore((s) => s.arrival?.icao ?? '');
  // A click while the route is being worked out would send the airports without it.
  const resolving = usePlanBuilderStore((s) => s.status === 'resolving');
  const aircraftQuery = useSimbriefAircraft(true);
  const { data: ownAirframes } = useSimbriefUserAirframes(signedIn);
  const generate = useGenerateOfp();
  const [signInOpen, setSignInOpen] = useState(false);
  // Required fields are only marked once the pilot has tried to create the OFP.
  const [attempted, setAttempted] = useState(false);
  const [created, setCreated] = useState<SimBriefOFP | null>(null);

  // The flight is the planner's, always: airports picked here go to the planner, and an edit
  // on the map while the pane is open lands here. Before the plan resolves it is the two
  // airports alone, and SimBrief finds the route.
  useEffect(() => {
    fillFromPlanner(
      plannerDraft ?? {
        ...EMPTY_DISPATCH_DRAFT,
        origin: departureIcao,
        destination: arrivalIcao,
      }
    );
  }, [plannerDraft, departureIcao, arrivalIcao, fillFromPlanner]);

  const aircraft = aircraftForIcao(aircraftQuery.data ?? [], draft.aircraftId);
  const airframes = useMemo(
    () => airframesFor(aircraft, ownAirframes ?? []),
    [aircraft, ownAirframes]
  );
  const airframe = airframes.find((a) => a.id === draft.airframeId);

  // One visit, reported once when the pane closes or the app quits with it open.
  const visit = useRef<SimbriefPaneVisit | null>(null);
  const shownState = {
    signedIn,
    aircraftIcao: aircraft?.icao,
    airframeOwn: airframe?.own,
    optionCount: Object.keys(draft.options).length,
  };
  const latestState = useRef(shownState);
  useEffect(() => {
    latestState.current = shownState;
  });
  const reportVisit = () => {
    if (!visit.current) return;
    trackEvent('simbrief_pane_closed', simbriefPaneSummary(visit.current, latestState.current));
    visit.current = null;
  };
  useEffect(() => {
    visit.current = { created: false, failure: null };
    return reportVisit;
  }, []);
  usePageHide(reportVisit);

  const context = { aircraft, airframe, units: weightUnit === 'kg' ? 'kgs' : 'lbs' } as const;
  // Which fields are wrong does not depend on the hour; the click places the takeoff time.
  const checked = requestFromDraft(draft, { ...context, nowMs: 0 });
  const invalid: DispatchField[] = checked.ok ? [] : checked.invalid;
  const missing: DispatchField[] = checked.ok || !attempted ? [] : checked.missing;
  // SimBrief's airport list is smaller than X-Plane's. One it refused stays marked, and
  // Create OFP stays off, until the pilot picks another.
  const unknownFields = unknownAirportFields(draft, refusedAirports);
  const unknownAirports = [...new Set(unknownFields.map((f) => draft[f].trim().toUpperCase()))];
  const flagged = new Set<DispatchField>([...invalid, ...missing, ...unknownFields]);

  // One click, one OFP: never called from anywhere but this button, never retried.
  const handleCreate = () => {
    setAttempted(true);
    const result = requestFromDraft(draft, { ...context, nowMs: clickTime() });
    if (!result.ok || unknownAirports.length > 0 || generate.isPending || resolving) return;
    generate.mutate(result.request, {
      onSuccess: (ofp) => {
        if (visit.current) visit.current.created = true;
        loadFromSimbrief(ofp);
        setCreated(ofp);
      },
      onError: (error) => {
        if (visit.current) visit.current.failure = error;
        const unknown = unknownAirportIn(error.message);
        if (unknown) addRefusedAirport(unknown);
      },
    });
  };

  const unit = t(`units.${weightUnit}`);
  const named = (fields: DispatchField[]) =>
    fields.map((field) => t(DISPATCH_FIELD_LABELS[field], { unit })).join(', ');
  const message =
    invalid.length > 0
      ? t('simbriefDialog.desk.check', { fields: named(invalid) })
      : unknownAirports.length > 0
        ? t('simbriefDialog.desk.unknownAirport', { airports: unknownAirports.join(', ') })
        : missing.length > 0
          ? t('simbriefDialog.desk.fillIn', { fields: named(missing) })
          : generate.error
            ? describeSimbriefError(generate.error, t)
            : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="planner-simbrief-pane">
      <header className="border-border/30 flex shrink-0 items-center gap-2 border-b px-2 py-3 pr-4">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => close(false)}
          aria-label={t('planBuilder.simbrief.back')}
          tooltip={t('planBuilder.simbrief.back')}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <SimbriefLogo size="sm" />
        <span className="min-w-0 truncate text-sm font-medium">
          {created ? t('planBuilder.simbrief.created') : t('simbriefDialog.desk.newOfp')}
        </span>
        {signedIn && username && (
          <span className="text-muted-foreground ml-auto min-w-0 truncate text-xs">{username}</span>
        )}
      </header>

      {created ? (
        <SimbriefPaneResult
          ofp={created}
          onOpenBriefing={() => openSimbriefDialog()}
          onBack={() => close(false)}
        />
      ) : (
        <>
          <ScrollArea className="min-h-0 flex-1">
            <SimbriefPaneForm
              aircraftList={aircraftQuery.data}
              aircraftUnavailable={aircraftQuery.isError}
              aircraft={aircraft}
              airframes={airframes}
              airframe={airframe}
              flagged={flagged}
              weightUnit={weightUnit}
            />
          </ScrollArea>
          <footer className="border-border/30 shrink-0 space-y-2 border-t px-4 py-3">
            {message && <p className="text-destructive text-xs">{message}</p>}
            {unknownAirports.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => close(false)}>
                {t('planBuilder.simbrief.back')}
              </Button>
            )}
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground line-clamp-2 min-w-0 text-xs">
                {signedIn ? t('simbriefDialog.desk.savedTo') : t('simbriefDialog.desk.needsSignIn')}
              </p>
              {signedIn ? (
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={handleCreate}
                  disabled={generate.isPending || resolving || unknownAirports.length > 0}
                >
                  {generate.isPending && <Spinner />}
                  {generate.isPending
                    ? t('simbriefDialog.desk.creating')
                    : t('simbriefDialog.desk.create')}
                </Button>
              ) : (
                <Button size="sm" className="shrink-0" onClick={() => setSignInOpen(true)}>
                  {t('settings.simbrief.account.signIn')}
                </Button>
              )}
            </div>
          </footer>
        </>
      )}
      <NavigraphSignInDialog open={signInOpen} onOpenChange={setSignInOpen} />
    </div>
  );
}
