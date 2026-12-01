import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CloudSun,
  Copy,
  Dices,
  Eraser,
  History,
  Link2,
  type LucideIcon,
  Mountain,
  PlaneLanding,
  PlaneTakeoff,
  RadioTower,
  RotateCcw,
  Route,
  Save,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSendWidgetsBack } from '@/components/Map/hooks/useFrontWidget';
import { StripToggle } from '@/components/layout/FlightPlanBar/StripToggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePageHide } from '@/hooks/usePageHide';
import { useUnits } from '@/hooks/useUnits';
import { type PlanVisit, planVisitSummary } from '@/lib/analytics/planVisit';
import { formatDuration } from '@/lib/flightRecorder/format';
import { suggestAlternate } from '@/lib/flightplan/builder/alternate';
import {
  cruiseBand,
  describeCruiseIssue,
  fitCruiseToBand,
  planIsEastbound,
  procedureFloorFt,
} from '@/lib/flightplan/builder/cruiseAdjust';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import {
  estimateFuelKg,
  estimateMinutes,
  greatCircleNm,
  isEastbound,
  suggestCruiseAltitudeFt,
} from '@/lib/flightplan/builder/geometry';
import { planningClass } from '@/lib/flightplan/builder/planningClass';
import {
  filedProcedureChoice,
  matchProcedure,
  procedureEntry,
  procedureExit,
  procedureJoins,
  proceduresForRunway,
  suggestProcedures,
} from '@/lib/flightplan/builder/procedures';
import { routeForClipboard, tokenizeRoute } from '@/lib/flightplan/builder/routeTokens';
import {
  cruiseFitsTrack,
  cruiseOnTracks,
  natCrossing,
  offeredTracks,
  trackInRoute,
} from '@/lib/flightplan/builder/trackChoice';
import type { LevelBand, PlanEndpoint, RouteToken } from '@/lib/flightplan/builder/types';
import { planWebLink } from '@/lib/nativeShell/appUrl';
import { formatApproachName } from '@/lib/parsers/nav/approachName';
import { chartTitleTags } from '@/lib/parsers/nav/faaChartIndex';
import { kgToLbs } from '@/lib/utils/format';
import type { NauticalMiles } from '@/lib/utils/geomath';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import type { Airport } from '@/lib/xplaneServices/dataService';
import {
  trackEvent,
  useAirportProcedures,
  useOceanicTracks,
  useTrackFeatureOpened,
} from '@/queries';
import { useAirportRunways } from '@/queries/useAirportRunways';
import { useLoadingStatus } from '@/queries/useAppQuery';
import { useMapStore } from '@/stores/mapStore';
import { type ExploreTab, routerOwnsRoute, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { usePlaneStore } from '@/stores/planeStore';
import type { RangeRingCategory } from '@/types/layers';
import type { ResolvedProcedure } from '@/types/navigation';
import { AirportPicker, toEndpoint } from './AirportPicker';
import { CruiseStat } from './CruiseStat';
import { EndpointLabel } from './EndpointLabel';
import { Field } from './Field';
import { LightSection } from './LightSection';
import { ProcedureSelect } from './ProcedureSelect';
import { RailEnd } from './RailEnd';
import { RouteEnd } from './RouteEnd';
import { RouteProblem } from './RouteProblem';
import { RunwaySelect } from './RunwaySelect';
import { Section } from './Section';
import { Stat } from './Stat';
import { TrackPicker } from './TrackPicker';
import { WindHint } from './WindHint';
import { ExploreFlyout } from './explore/ExploreFlyout';

const RESOLVE_DEBOUNCE_MS = 400;
const NO_PROCEDURES: ResolvedProcedure[] = [];
const FIELD_CLASS = 'h-9 w-full font-mono text-sm';

/** The approach picker shows chart-style names; the chosen value stays the raw identifier. */
const approachLabel = (p: ResolvedProcedure) =>
  formatApproachName(p.name, p.approachType, p.approachQualifier2, p.orLocalizer, p.helicopter);
/** The procedures X-Plane's own data has; the same empty list every time there are none. */
function inXPlane(list: readonly unknown[] | undefined): ResolvedProcedure[] {
  const all = (list as ResolvedProcedure[] | undefined) ?? NO_PROCEDURES;
  if (!all.some((p) => p.faaOnly)) return all;
  return all.filter((p) => !p.faaOnly);
}
const CLASSES: RangeRingCategory[] = ['jet', 'turboprop', 'prop'];
/** Explore flyout tabs, in header order. */
const EXPLORE_TABS = [
  { id: 'random', icon: Dices },
  { id: 'routes', icon: Route },
  { id: 'weather', icon: CloudSun },
  { id: 'online', icon: RadioTower },
  { id: 'logbook', icon: History },
] as const satisfies ReadonlyArray<{ id: ExploreTab; icon: LucideIcon }>;

interface FlightPlanBuilderProps {
  airports: Airport[];
  foldForSpace: boolean;
  inlineExplore: boolean;
  onActivate: () => void;
}

function FlightPlanBuilder({
  airports,
  foldForSpace,
  inlineExplore,
  onActivate,
}: FlightPlanBuilderProps) {
  const { t } = useTranslation();
  const sendWidgetsBack = useSendWidgetsBack();
  // A SID or STAR says what its chart title does (OBSTACLE, RNAV) in the picker; the chosen value
  // stays the raw identifier.
  const chartLabel = useCallback(
    (p: ResolvedProcedure) =>
      [p.name, ...chartTitleTags(p).map((tag) => `(${t(`procedures.${tag}`)})`)].join(' '),
    [t]
  );
  const units = useUnits();
  const isOpen = usePlanBuilderStore((s) => s.isOpen);
  useTrackFeatureOpened('flight_plan_builder', isOpen);
  const close = usePlanBuilderStore((s) => s.close);
  const panel = usePlanBuilderStore((s) => s.panel);
  const setPanel = usePlanBuilderStore((s) => s.setPanel);
  const folded = panel === 'rail' || foldForSpace;
  // Compact: a read-out of the plan for flying, sized to its content. Only the swap stays.
  const compact = panel === 'half';
  const undoDraft = usePlanBuilderStore((s) => s.undoDraft);
  const reset = usePlanBuilderStore((s) => s.reset);
  const restoreDraft = usePlanBuilderStore((s) => s.restoreDraft);
  const showOnMap = usePlanBuilderStore((s) => s.showOnMap);
  const departure = usePlanBuilderStore((s) => s.departure);
  // A plan loaded by code alone (a file, a link) knows no airport names; the list does.
  const airportName = useCallback(
    (icao: string) => airports.find((a) => a.icao === icao)?.name,
    [airports]
  );
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const status = usePlanBuilderStore((s) => s.status);
  const result = usePlanBuilderStore((s) => s.result);
  const alternate = usePlanBuilderStore((s) => s.alternate ?? null);
  const setAlternate = usePlanBuilderStore((s) => s.setAlternate);
  const trackRequest = usePlanBuilderStore((s) => s.trackRequest);
  const clearTrackRequest = usePlanBuilderStore((s) => s.clearTrackRequest);
  const savedPath = usePlanBuilderStore((s) => s.savedPath);
  const autoRouting = usePlanBuilderStore((s) => s.autoRouting);
  const autoRoutedText = usePlanBuilderStore((s) => s.autoRoutedText);
  const setDeparture = usePlanBuilderStore((s) => s.setDeparture);
  const setArrival = usePlanBuilderStore((s) => s.setArrival);
  const setRunway = usePlanBuilderStore((s) => s.setRunway);
  const setProcedureChoice = usePlanBuilderStore((s) => s.setProcedureChoice);
  // Stable handlers: ProcedureSelect is memoised, and an inline lambda would re-render
  // its hundred items on every planner render
  type Choice = Parameters<typeof setProcedureChoice>[1];
  const onSidChange = useCallback(
    (choice: Choice) => setProcedureChoice('sid', choice),
    [setProcedureChoice]
  );
  const onStarChange = useCallback(
    (choice: Choice) => setProcedureChoice('star', choice),
    [setProcedureChoice]
  );
  const onApproachChange = useCallback(
    (choice: Choice) => setProcedureChoice('approach', choice),
    [setProcedureChoice]
  );
  const setResolvedProcedures = usePlanBuilderStore((s) => s.setResolvedProcedures);
  const swapEndpoints = usePlanBuilderStore((s) => s.swapEndpoints);
  const setRouteText = usePlanBuilderStore((s) => s.setRouteText);
  const removeRouteToken = usePlanBuilderStore((s) => s.removeRouteToken);
  const routeNotes = usePlanBuilderStore((s) => s.routeNotes);
  const routeSource = usePlanBuilderStore((s) => s.routeSource);
  const linkAirac = usePlanBuilderStore((s) => s.linkAirac);
  // The cycle of the nav data in use, "2611"; null while it loads or when unknown.
  const navCycle = useLoadingStatus().data?.status.sources?.global.cycle ?? null;
  const addRouteNote = usePlanBuilderStore((s) => s.addRouteNote);
  const setCruiseAltitude = usePlanBuilderStore((s) => s.setCruiseAltitude);
  const adjustCruiseAltitude = usePlanBuilderStore((s) => s.adjustCruiseAltitude);
  const procedures = usePlanBuilderStore((s) => s.procedures);
  const aircraftClass = usePlanBuilderStore((s) => s.aircraftClass);
  const setAircraftClass = usePlanBuilderStore((s) => s.setAircraftClass);
  const resolve = usePlanBuilderStore((s) => s.resolve);
  const autoRoute = usePlanBuilderStore((s) => s.autoRoute);
  const saveToXPlane = usePlanBuilderStore((s) => s.saveToXPlane);
  const profileStripOpen = useMapStore((s) => s.profileStripOpen);
  const setProfileStripOpen = useMapStore((s) => s.setProfileStripOpen);
  const startAtDeparture = usePlanBuilderStore((s) => s.startAtDeparture);
  const aircraftCategory = usePlaneStore((s) => s.state?.aircraftCategory);
  const [saving, setSaving] = useState(false);
  const explore = usePlanBuilderStore((s) => s.explore);
  const setExplore = usePlanBuilderStore((s) => s.setExplore);
  const showExplore = explore !== null && !folded;
  const exploreInPanel = showExplore && inlineExplore;

  // One visit to the planner, reported as flight_plan_closed when it closes.
  const visitRef = useRef<PlanVisit | null>(null);
  const markVisit = (update: Partial<PlanVisit>) => {
    if (visitRef.current) Object.assign(visitRef.current, update);
  };
  const reportVisit = useCallback(() => {
    const visit = visitRef.current;
    visitRef.current = null;
    if (!visit) return;
    const plan = usePlanBuilderStore.getState();
    const planClass =
      plan.aircraftClass ?? planningClass(usePlaneStore.getState().state?.aircraftCategory);
    trackEvent('flight_plan_closed', planVisitSummary(plan, visit, planClass, performance.now()));
  }, []);
  useEffect(() => {
    if (isOpen) {
      visitRef.current = {
        openedAt: performance.now(),
        route: usePlanBuilderStore.getState().routeText.trim() ? 'restored' : null,
        randomArrival: null,
        saved: false,
        startSet: false,
      };
      return;
    }
    reportVisit();
  }, [isOpen, reportVisit]);
  // The planner is often still open when the app quits; that visit counts too.
  usePageHide(reportVisit);

  const { data: depProcedures, isLoading: depLoading } = useAirportProcedures(
    isOpen ? (departure?.icao ?? null) : null
  );
  const { data: arrProcedures, isLoading: arrLoading } = useAirportProcedures(
    isOpen ? (arrival?.icao ?? null) : null
  );
  // The IPC returns procedures already resolved to coordinates despite the narrower type.
  // The FAA's helicopter procedures are left out: X-Plane does not have them, so a plan saved
  // with one named would not load in the simulator. They stay on the airport card.
  const sids = useMemo(() => inXPlane(depProcedures?.sids), [depProcedures]);
  const stars = useMemo(() => inXPlane(arrProcedures?.stars), [arrProcedures]);
  const approaches = useMemo(() => inXPlane(arrProcedures?.approaches), [arrProcedures]);

  // Resolve a beat after the last edit, and once when the panel opens with a stored draft.
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => void resolve(), RESOLVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    isOpen,
    departure?.icao,
    departure?.runway,
    arrival?.icao,
    arrival?.runway,
    routeText,
    cruiseAltitudeFt,
    resolve,
  ]);

  const cls = aircraftClass ?? planningClass(aircraftCategory);

  // Published joins for the router: SID exits and STAR or approach entries for the chosen
  // runways, so it can pick the procedures along with the airways.
  const joins = useMemo(
    () => ({
      exits: procedureJoins(proceduresForRunway(sids, departure?.runway), procedureExit),
      entries: procedureJoins(
        proceduresForRunway(stars.length > 0 ? stars : approaches, arrival?.runway),
        procedureEntry
      ),
    }),
    [sids, stars, approaches, departure?.runway, arrival?.runway]
  );

  // A new pair of airports with nothing typed gets an airway route straight away, once per pair,
  // so clearing the field on purpose stays cleared. Waits for the procedures so joins are known.
  // The router picks airways for the cruise level, so a missing cruise is guessed from the
  // great-circle distance first; routing at the router's own default would favour the lower
  // airways and leave a jet flagged on every one of them.
  // North Atlantic tracks for the crossing, if the pair makes one. The cruise suggested for a
  // crossing lands on a level the tracks offer, so the router can take a track straight away.
  const crossing = departure && arrival ? natCrossing(departure, arrival) : null;
  const { data: natFeed } = useOceanicTracks(isOpen && crossing !== null);
  // The level the app picks: by distance, class and direction, then onto the tracks of a
  // crossing, then inside what an existing route and its procedures allow.
  const suggestCruise = (
    departure: PlanEndpoint,
    arrival: PlanEndpoint,
    distanceNm: NauticalMiles,
    band?: LevelBand
  ) => {
    const eastbound = isEastbound(departure, arrival);
    let suggested = suggestCruiseAltitudeFt(distanceNm, cls, eastbound);
    if (crossing)
      suggested = cruiseOnTracks(suggested, offeredTracks(natFeed, crossing), eastbound);
    if (band) suggested = fitCruiseToBand(suggested, band, eastbound);
    return suggested;
  };

  const autoRoutedPair = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !departure || !arrival || routeText !== '') return;
    if (depLoading || arrLoading) return;
    const pair = `${departure.icao}-${arrival.icao}`;
    if (autoRoutedPair.current === pair) return;
    if (cruiseAltitudeFt === null) {
      // A crossing waits for the track message, like the procedures, so the cruise fits it.
      if (crossing && natFeed === undefined) return;
      setCruiseAltitude(suggestCruise(departure, arrival, greatCircleNm(departure, arrival)));
      return;
    }
    autoRoutedPair.current = pair;
    void autoRoute(joins);
    // suggestCruise is rebuilt every render from values that are all listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOpen,
    departure,
    arrival,
    routeText,
    cruiseAltitudeFt,
    cls,
    crossing,
    natFeed,
    setCruiseAltitude,
    autoRoute,
    joins,
    depLoading,
    arrLoading,
  ]);

  // An alternate is suggested once per arrival; the user can still pick another.
  useEffect(() => {
    if (!arrival || alternate !== null) return;
    const pick = suggestAlternate(airports, arrival, departure?.icao ?? null, cls);
    if (pick) setAlternate(toEndpoint(pick));
  }, [airports, arrival, alternate, departure?.icao, cls, setAlternate]);

  // A stored draft knows its runway names but not their geometry; fill it in once apt.dat is read.
  const { data: depRunways } = useAirportRunways(isOpen ? (departure?.icao ?? null) : null);
  const { data: arrRunways } = useAirportRunways(isOpen ? (arrival?.icao ?? null) : null);
  useEffect(() => {
    if (departure?.runway && !departure.runwayEnd) {
      const end = depRunways?.find((e) => e.name === departure.runway);
      if (end) setRunway('departure', departure.runway, end);
    }
    if (arrival?.runway && !arrival.runwayEnd) {
      const end = arrRunways?.find((e) => e.name === arrival.runway);
      if (end) setRunway('arrival', arrival.runway, end);
    }
  }, [departure, arrival, depRunways, arrRunways, setRunway]);

  // Pick procedures the way a dispatcher would, once per runway/route combination: the SID that
  // exits where the route starts, the STAR that enters where it ends, and the best approach for
  // the runway. Only empty slots are filled, so a choice (or a deliberate "none") stays put until
  // the runway, the route or the STAR changes (the STAR decides the approach transition).
  const suggestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || depLoading || arrLoading) return;
    const enroute =
      result?.plan.waypoints.filter((w) => w.via !== 'ADEP' && w.via !== 'ADES') ?? [];
    const firstEnrouteFixId = enroute[0]?.id;
    const lastEnrouteFixId = enroute[enroute.length - 1]?.id;
    const key = [
      departure?.icao,
      departure?.runway,
      arrival?.icao,
      arrival?.runway,
      arrival?.star?.name,
      firstEnrouteFixId,
      lastEnrouteFixId,
    ].join('|');
    if (suggestedFor.current === key) return;
    suggestedFor.current = key;
    const suggestion = suggestProcedures({
      sids,
      stars,
      approaches,
      departureRunway: departure?.runway,
      arrivalRunway: arrival?.runway,
      firstEnrouteFixId,
      lastEnrouteFixId,
      star: matchProcedure(stars, arrival?.star, arrival?.runway),
    });
    if (departure?.runway && !departure.sid && suggestion.sid) {
      setProcedureChoice('sid', suggestion.sid);
    }
    if (arrival?.runway && !arrival.star && suggestion.star) {
      setProcedureChoice('star', suggestion.star);
    }
    if (arrival?.runway && !arrival.approach && suggestion.approach) {
      setProcedureChoice('approach', suggestion.approach);
    }
  }, [
    isOpen,
    depLoading,
    arrLoading,
    result,
    departure,
    arrival,
    sids,
    stars,
    approaches,
    setProcedureChoice,
  ]);

  // Turn the persisted procedure names back into resolved procedures whenever data or choices change.
  useEffect(() => {
    setResolvedProcedures({
      sid: matchProcedure(sids, departure?.sid, departure?.runway),
      star: matchProcedure(stars, arrival?.star, arrival?.runway),
      approach: matchProcedure(approaches, arrival?.approach, arrival?.runway),
    });
  }, [
    sids,
    stars,
    approaches,
    departure?.sid,
    departure?.runway,
    arrival?.star,
    arrival?.approach,
    arrival?.runway,
    setResolvedProcedures,
  ]);

  const distanceNm = result?.distanceNm ?? 0;
  const tokens = useMemo(() => result?.tokens ?? [], [result]);
  // Warnings are used as typed and shown with the track detail, not as skipped tokens.
  const problems = useMemo(
    () =>
      tokens
        .map((token, index) => ({ token, index }))
        .filter(({ token }) => token.status === 'unknown' || token.status === 'invalid'),
    [tokens]
  );
  const routeIssues = useMemo(
    () => tokens.flatMap((tk) => (tk.status === 'warning' && tk.issue ? [tk.issue] : [])),
    [tokens]
  );
  // Airways used as typed but flagged; a partial track is explained by the track picker.
  const checks = useMemo(
    () =>
      tokens
        .map((token, index) => ({ token, index }))
        .filter(({ token }) => token.status === 'warning' && token.issue !== 'trackPartial'),
    [tokens]
  );
  // Tokens the lexer trimmed, so the pilot can see the speed and level notes were dropped.
  const trimmed = useMemo(
    () => tokens.map((token, index) => ({ token, index })).filter(({ token }) => token.original),
    [tokens]
  );
  // One line on what the planner did to the filed text: where it came from, what it dropped
  // and what it moved into the pickers.
  const adjustedSummary = [
    routeSource ? t('planBuilder.routeFromPilot') : null,
    trimmed.length > 0 ? t('planBuilder.adjustments.speedLevel', { count: trimmed.length }) : null,
    ...routeNotes.map((note) => t(`planBuilder.adjustments.${note.kind}`, { name: note.text })),
  ]
    .filter(Boolean)
    .join(', ');
  const used = (tk: RouteToken) => tk.status === 'ok' || tk.status === 'warning';
  const fixCount = tokens.filter((tk) => used(tk) && tk.kind !== 'airway').length;
  const airwayCount = tokens.filter((tk) => used(tk) && tk.kind === 'airway').length;
  const ready = status === 'ready' && result !== null;

  // A SID or STAR filed in the route text belongs in its picker. When the airport publishes
  // it, the planner moves it there and says so under "Adjusted"; otherwise it stays listed as
  // not used, with the reason.
  useEffect(() => {
    if (!ready || tokens.length === 0) return;
    const typed = tokenizeRoute(routeText);
    const move = (
      kind: 'sid' | 'star',
      token: RouteToken | undefined,
      list: ResolvedProcedure[],
      neighbour: string | undefined,
      typedIndex: number
    ) => {
      if (!token || token.issue !== 'procedureName' || typedIndex < 0) return false;
      const choice = filedProcedureChoice(list, token.text, neighbour);
      if (!choice) return false;
      setProcedureChoice(kind, choice);
      addRouteNote({ text: token.text, kind });
      removeRouteToken(typedIndex);
      return true;
    };
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    if (move('sid', first, sids, tokens[1]?.text, first ? typed.indexOf(first.text) : -1)) return;
    move(
      'star',
      last,
      stars,
      tokens[tokens.length - 2]?.text,
      last ? typed.lastIndexOf(last.text) : -1
    );
  }, [ready, tokens, routeText, sids, stars, setProcedureChoice, addRouteNote, removeRouteToken]);

  // Procedures a loaded .fms file names go to the pickers once the airport data is here. A
  // transition line may name the fix the route meets the procedure at rather than a published
  // transition, which `filedProcedureChoice` falls back from. One the data does not publish is
  // noted under "Adjusted" and its slot left to the suggestion above.
  const filedProcedures = usePlanBuilderStore((s) => s.filedProcedures);
  const setFiledProcedures = usePlanBuilderStore((s) => s.setFiledProcedures);
  useEffect(() => {
    if (!filedProcedures || !isOpen || depProcedures === undefined || arrProcedures === undefined) {
      return;
    }
    const lists = { sid: sids, star: stars, approach: approaches } as const;
    for (const kind of ['sid', 'star', 'approach'] as const) {
      const filed = filedProcedures[kind];
      if (!filed) continue;
      const choice = filedProcedureChoice(lists[kind], filed.name, filed.transition);
      if (choice) setProcedureChoice(kind, choice);
      else addRouteNote({ text: filed.name, kind: `${kind}Missing` });
    }
    setFiledProcedures(null);
  }, [
    filedProcedures,
    isOpen,
    depProcedures,
    arrProcedures,
    sids,
    stars,
    approaches,
    setProcedureChoice,
    addRouteNote,
    setFiledProcedures,
  ]);

  // Departure, resolved en-route fixes and arrival, so the light band follows
  // the filed route rather than the great circle between the airports.
  const lightRoutePoints = useMemo(() => {
    if (!departure || !arrival) return [];
    const fixes = (result?.enriched.waypoints ?? []).filter(
      (w) => w.found && Number.isFinite(w.latitude) && Number.isFinite(w.longitude)
    );
    return [departure, ...fixes, arrival].map((p) => ({
      latitude: p.latitude,
      longitude: p.longitude,
    }));
  }, [departure, arrival, result]);
  const hasEndpoints = !!departure && !!arrival;
  const resolving = hasEndpoints && (status === 'resolving' || !result);

  // Why the cruise is not on a level the airways, procedures and direction allow. Two airways
  // that never share a level are a conflict no cruise can fix, so that banner has no Adjust.
  const cruiseIssue = useMemo(() => {
    if (!ready || !result || !departure || !arrival) return null;
    const band = cruiseBand(result.levels, procedureFloorFt(procedures));
    const eastbound = planIsEastbound(departure, arrival);
    const issue = describeCruiseIssue(cruiseAltitudeFt, band, result.levelSetters, eastbound);
    if (!issue) return null;
    switch (issue.kind) {
      case 'conflict': {
        const ceiling = formatLevel(issue.ceilingFt);
        const floor = formatLevel(issue.floorFt);
        const text =
          issue.low && issue.high
            ? t('planBuilder.cruiseConflict', { low: issue.low, ceiling, high: issue.high, floor })
            : issue.low
              ? t('planBuilder.cruiseConflictProcedure', { low: issue.low, ceiling, floor })
              : t('planBuilder.cruiseConflictPlain', { ceiling, floor });
        return { text, adjustable: false };
      }
      case 'aboveCeiling': {
        const level = formatLevel(issue.ceilingFt);
        return {
          text: issue.airway
            ? t('planBuilder.cruiseAirwayCeiling', { airway: issue.airway, level })
            : t('planBuilder.cruiseAboveCeiling', { level }),
          adjustable: true,
        };
      }
      case 'belowFloor': {
        const level = formatLevel(issue.floorFt);
        return {
          text: issue.airway
            ? t('planBuilder.cruiseAirwayFloor', { airway: issue.airway, level })
            : t('planBuilder.cruiseBelowFloor', { level }),
          adjustable: true,
        };
      }
      case 'parity':
        return {
          text: t(issue.eastbound ? 'planBuilder.cruiseOddLevels' : 'planBuilder.cruiseEvenLevels'),
          adjustable: true,
        };
    }
  }, [ready, result, departure, arrival, cruiseAltitudeFt, procedures, t]);

  // Cruise is picked for the user from distance, aircraft class and direction of flight,
  // inside what the resolved route allows.
  useEffect(() => {
    if (!ready || !result || !departure || !arrival || cruiseAltitudeFt !== null) return;
    if (crossing && natFeed === undefined) return;
    const band = cruiseBand(result.levels, procedureFloorFt(procedures));
    setCruiseAltitude(suggestCruise(departure, arrival, distanceNm, band));
    // suggestCruise is rebuilt every render from values that are all listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    result,
    procedures,
    departure,
    arrival,
    cruiseAltitudeFt,
    distanceNm,
    cls,
    crossing,
    natFeed,
    setCruiseAltitude,
  ]);

  // A new class means a new cruise level, and the airways that suit it; route again once it is
  // set. A route the pilot typed or edited stays theirs: only the cruise follows the class.
  // Ownership is checked again when the route runs, since a route still being built at the
  // click lands afterwards, and the pilot may have typed in between.
  const rerouteAfterCruise = useRef(false);
  useEffect(() => {
    if (!rerouteAfterCruise.current || cruiseAltitudeFt === null || autoRouting) return;
    rerouteAfterCruise.current = false;
    if (!routerOwnsRoute(usePlanBuilderStore.getState())) return;
    markVisit({ route: 'auto' });
    void autoRoute(joins);
  }, [cruiseAltitudeFt, autoRouting, autoRoute, joins]);

  // A new cruise on a route the router built is routed again for that level, so the plan
  // stays legal without the pilot noticing. A route the pilot typed or edited is theirs: the
  // banner says what it allows and Adjust moves the level instead. The first suggestion
  // (from no cruise) is routed by the pair effect above, and a track pick routes itself.
  const previousCruise = useRef(cruiseAltitudeFt);
  useEffect(() => {
    const previous = previousCruise.current;
    previousCruise.current = cruiseAltitudeFt;
    if (previous === null || cruiseAltitudeFt === null || previous === cruiseAltitudeFt) return;
    if (!isOpen || autoRouting || !routerOwnsRoute({ routeText, autoRoutedText })) return;
    markVisit({ route: 'auto' });
    void autoRoute(joins, trackInRoute(routeText));
    // Only a cruise change should route again; the rest is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cruiseAltitudeFt]);

  const handleAutoRoute = async () => {
    const ok = await autoRoute(joins);
    trackEvent('flight_plan_auto_routed', { success: ok });
    if (ok) markVisit({ route: 'auto' });
    if (!ok)
      toastError(
        'flight_plan',
        { action: 'auto_route', cause: 'no_route' },
        t('planBuilder.autoRouteFailed')
      );
  };

  // The chosen track is whatever the route files. Picking a chip or a track on the map routes
  // through it, and takes the cruise along onto a level that track offers.
  const selectedTrack = useMemo(() => trackInRoute(routeText), [routeText]);
  const handlePickTrack = async (track: string | null) => {
    const picked = track
      ? (natFeed?.messages ?? []).flatMap((m) => m.tracks).find((tr) => tr.name === track)
      : undefined;
    if (
      picked &&
      departure &&
      arrival &&
      cruiseAltitudeFt !== null &&
      !cruiseFitsTrack(picked, cruiseAltitudeFt)
    ) {
      setCruiseAltitude(
        cruiseOnTracks(cruiseAltitudeFt, [picked], isEastbound(departure, arrival))
      );
    }
    const ok = await autoRoute(joins, track);
    if (!ok)
      toastError(
        'flight_plan',
        { action: 'auto_route', cause: 'no_route' },
        t('planBuilder.autoRouteFailed')
      );
  };
  useEffect(() => {
    if (!trackRequest) return;
    clearTrackRequest();
    void handlePickTrack(trackRequest.track);
    // The handler closes over the latest joins; only the request itself should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackRequest, clearTrackRequest]);

  // Chart apps and EFBs take the route pasted in, in the shape of SimBrief's "Copy for Charts".
  const clipboardRoute = routeForClipboard(
    routeText,
    departure && {
      icao: departure.icao,
      runway: departure.runway,
      procedure: departure.sid?.name,
    },
    arrival && { icao: arrival.icao, runway: arrival.runway, procedure: arrival.star?.name }
  );
  const handleCopyRoute = async () => {
    const route = clipboardRoute;
    if (!route) return;
    await window.appAPI.clipboardWrite(route);
    toast.success(t('common.copiedToClipboard'));
  };
  // The same route as a web address anyone can click, in Discord too.
  const shareLink = planWebLink({
    from: departure?.icao,
    to: arrival?.icao,
    via: routeText,
    airac: navCycle,
  });
  const handleCopyLink = async () => {
    if (!shareLink) return;
    await window.appAPI.clipboardWrite(shareLink);
    toast.success(t('common.copiedToClipboard'));
  };

  const handleRouteTyped = (text: string) => {
    setRouteText(text);
    markVisit({ route: 'typed' });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const path = await saveToXPlane();
      if (path) {
        trackEvent('flight_plan_saved', {});
        markVisit({ saved: true });
        toast.success(t('planBuilder.saved', { path }));
      }
    } catch (err) {
      toastError(
        'flight_plan',
        { action: 'save_plan', cause: err },
        t('planBuilder.saveFailed', { error: (err as Error).message })
      );
    } finally {
      setSaving(false);
    }
  };

  // The New plan button holds the cleared draft until both new endpoints are selected.
  const handleNewPlan = () => {
    if (undoDraft) restoreDraft(undoDraft);
    else reset();
  };
  const handleClearRoute = () => {
    const previous = routeText;
    setRouteText('');
    toast(t('planBuilder.routeCleared'), {
      action: { label: t('common.undo'), onClick: () => setRouteText(previous) },
    });
  };

  if (!isOpen) return null;

  const routeStatus = !hasEndpoints ? (
    <span className="text-muted-foreground">{t('planBuilder.pickEndpoints')}</span>
  ) : resolving ? (
    <span className="text-muted-foreground inline-flex items-center gap-1.5">
      <Spinner className="size-4" />
      {t('planBuilder.resolving')}
    </span>
  ) : tokens.length === 0 ? (
    <span className="text-muted-foreground inline-flex items-center gap-1.5">
      <CheckCircle2 className="text-success h-4 w-4" />
      {t('planBuilder.directRoute')}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5">
      {problems.length > 0 ? (
        <AlertTriangle className="text-warning h-4 w-4" />
      ) : (
        <CheckCircle2 className="text-success h-4 w-4" />
      )}
      <span>{t('planBuilder.routeSummary', { fixes: fixCount, airways: airwayCount })}</span>
    </span>
  );

  return (
    <div
      data-map-dock="left"
      data-map-profile-inset={!folded && panel === 'full' ? '' : undefined}
      data-testid="planner-dock"
      onPointerDownCapture={sendWidgetsBack}
      className={cn(
        // left-12 leaves the map's own buttons in the bottom-left corner in reach (GitHub #425).
        'absolute top-[var(--map-panel-top,4rem)] z-30 flex max-h-[calc(100%-var(--map-panel-top,4rem)-1rem)] flex-col',
        folded || compact ? 'left-2 sm:left-4' : 'left-12',
        folded ? 'w-12' : 'w-[26rem] max-w-[calc(75%-7rem)] max-sm:max-w-[calc(100%-8rem)]',
        !folded && panel === 'full' && 'bottom-4'
      )}
    >
      <div className="border-border/40 bg-card/95 relative flex min-h-0 flex-auto flex-col overflow-hidden rounded-lg border backdrop-blur-sm">
        {/* Folded: a slim rail with the route's ends, same as the airport panel */}
        <div className={cn('bg-card flex flex-col items-center py-5', !folded && 'hidden')}>
          <Button
            variant="ghost"
            size="icon"
            className="mb-4 h-8 w-8"
            onClick={() => {
              onActivate();
              if (panel === 'rail') setPanel('full');
            }}
            aria-label={t('planBuilder.expand')}
            title={t('planBuilder.expand')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          {/* Each end opens its airport; the arrows between them swap the two (GitHub #428). */}
          <span
            className="text-muted-foreground flex items-center gap-1 text-sm"
            style={{ writingMode: 'vertical-rl' }}
          >
            <RailEnd icao={departure?.icao} />
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-foreground"
              onClick={swapEndpoints}
              disabled={!departure && !arrival}
              aria-label={t('planBuilder.swap')}
              title={t('planBuilder.swap')}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </Button>
            <RailEnd icao={arrival?.icao} />
          </span>
        </div>
        <header
          className={cn(
            'border-border/30 shrink-0 border-b px-4 py-3',
            (folded || exploreInPanel) && 'hidden'
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Route className="text-primary h-4 w-4 shrink-0" />
              <span className="truncate text-sm font-medium">{t('planBuilder.title')}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {/* In the header: the row under the route has no room left beside its status. */}
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={handleCopyLink}
                disabled={!shareLink}
                tooltip={t('planBuilder.copyLink')}
                aria-label={t('planBuilder.copyLink')}
              >
                <Link2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                className={cn(
                  'max-sm:px-1.5',
                  undoDraft
                    ? 'text-primary bg-primary/10'
                    : 'text-muted-foreground hover:text-foreground'
                )}
                onClick={handleNewPlan}
                disabled={!undoDraft && !departure && !arrival && !routeText}
                tooltip={t(undoDraft ? 'common.undo' : 'planBuilder.newPlan')}
              >
                {undoDraft ? (
                  <ChevronLeft className="h-3.5 w-3.5" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span className="max-sm:hidden">
                  {t(undoDraft ? 'common.undo' : 'planBuilder.newPlan')}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground/40 hover:text-foreground"
                onClick={() => setPanel(panel === 'half' ? 'full' : 'half')}
                tooltip={compact ? t('planBuilder.fullHeight') : t('planBuilder.halfHeight')}
              >
                {compact ? (
                  <ChevronsUpDown className="h-4 w-4" />
                ) : (
                  <ChevronsDownUp className="h-4 w-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground/40 hover:text-foreground"
                onClick={() => setPanel('rail')}
                tooltip={t('planBuilder.collapse')}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={close}
                tooltip={t('common.close')}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </header>

        <ScrollArea className={cn('min-h-0 flex-1', (folded || exploreInPanel) && 'hidden')}>
          <div className="border-border/30 space-y-3 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <RouteEnd
                endpoint={departure}
                fallback={t('planBuilder.departure')}
                nameOf={airportName}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground shrink-0"
                onClick={swapEndpoints}
                disabled={!departure && !arrival}
                tooltip={t('planBuilder.swap')}
              >
                <ArrowLeftRight className="h-4 w-4" />
              </Button>
              <RouteEnd
                endpoint={arrival}
                fallback={t('planBuilder.arrival')}
                nameOf={airportName}
                align="right"
              />
            </div>

            <div className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
              <Stat
                label={t('planBuilder.distance')}
                value={ready ? units.distance(distanceNm as NauticalMiles) : '—'}
              />
              <Stat
                label={t('planBuilder.ete')}
                value={ready ? formatDuration(estimateMinutes(distanceNm, cls) * 60) : '—'}
              />
              {compact ? (
                <Stat label={t('planBuilder.cruiseShort')} value={formatLevel(cruiseAltitudeFt)} />
              ) : (
                <CruiseStat
                  label={t('planBuilder.cruiseShort')}
                  value={cruiseAltitudeFt}
                  onChange={setCruiseAltitude}
                />
              )}
              <Stat
                label={t('planBuilder.fuel')}
                value={ready ? units.weight(kgToLbs(estimateFuelKg(distanceNm, cls))) : '—'}
              />
            </div>

            {cruiseIssue && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-warning flex min-w-0 items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="line-clamp-2" title={cruiseIssue.text}>
                    {cruiseIssue.text}
                  </span>
                </span>
                {cruiseIssue.adjustable && (
                  <Button
                    variant="outline"
                    size="xs"
                    className="shrink-0"
                    onClick={adjustCruiseAltitude}
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                    {t('planBuilder.adjustCruise')}
                  </Button>
                )}
              </div>
            )}

            {compact && routeText && (
              <p
                className="text-muted-foreground truncate font-mono text-xs tracking-wide uppercase"
                title={routeText}
              >
                {routeText}
              </p>
            )}

            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2',
                compact && 'hidden'
              )}
            >
              <span className="xp-label min-w-0 truncate">{t('planBuilder.aircraft')}</span>
              <ToggleGroup
                type="single"
                size="xs"
                variant="outline"
                value={cls}
                onValueChange={(v) => {
                  if (!v) return;
                  setAircraftClass(v as RangeRingCategory);
                  rerouteAfterCruise.current =
                    autoRouting || routerOwnsRoute({ routeText, autoRoutedText });
                }}
              >
                {CLASSES.map((c) => (
                  <ToggleGroupItem key={c} value={c}>
                    {t(`planBuilder.class.${c}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <ToggleGroup
              type="single"
              size="xs"
              variant="subtle"
              value={explore ?? ''}
              onValueChange={(v) => setExplore(v ? (v as ExploreTab) : null)}
              className={cn('w-full', compact && 'hidden')}
            >
              {EXPLORE_TABS.map(({ id, icon: Icon }) => (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem
                      value={id}
                      className="min-w-0 flex-1"
                      aria-label={t(`explore.tabs.${id}`)}
                    >
                      <Icon />
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>{t(`explore.tabs.${id}`)}</TooltipContent>
                </Tooltip>
              ))}
            </ToggleGroup>
          </div>
          <div className={cn('space-y-5 p-4', compact && 'hidden')}>
            <div className="space-y-3">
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
                    <WindHint
                      icao={departure.icao}
                      selected={departure.runway}
                      onUse={(end) => setRunway('departure', end.name, end)}
                    />
                  </>
                )}
              </section>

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
                    <WindHint
                      icao={arrival.icao}
                      selected={arrival.runway}
                      onUse={(end) => setRunway('arrival', end.name, end)}
                    />
                    <Field
                      label={
                        alternate
                          ? t('planBuilder.alternateAt', {
                              value: units.distance(
                                greatCircleNm(arrival, alternate) as NauticalMiles
                              ),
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
            </div>

            <Section title={t('planBuilder.sections.enroute')}>
              <Textarea
                value={routeText}
                onChange={(e) => handleRouteTyped(e.target.value)}
                placeholder={t('planBuilder.routePlaceholder')}
                className="[field-sizing:content] max-h-36 min-h-[3.25rem] resize-none overflow-y-auto font-mono text-sm leading-6 tracking-wide uppercase"
                spellCheck={false}
              />
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 truncate">{routeStatus}</div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleCopyRoute}
                    disabled={clipboardRoute.length === 0}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {t('planBuilder.copy')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleClearRoute}
                    disabled={routeText.length === 0}
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    {t('planBuilder.clear')}
                  </Button>
                  <Button
                    variant="default"
                    size="xs"
                    onClick={handleAutoRoute}
                    disabled={!hasEndpoints || autoRouting}
                  >
                    {autoRouting ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    {autoRouting ? t('planBuilder.autoRouting') : t('planBuilder.autoRoute')}
                  </Button>
                </div>
              </div>
              {crossing && natFeed && (
                <TrackPicker
                  feed={natFeed}
                  direction={crossing}
                  selected={selectedTrack}
                  cruiseAltitudeFt={cruiseAltitudeFt}
                  issues={routeIssues}
                  disabled={autoRouting}
                  onPick={(track) => void handlePickTrack(track)}
                />
              )}
              {problems.length > 0 && (
                <div className="space-y-1.5">
                  <span className="xp-label">{t('planBuilder.notUsed')}</span>
                  <ul className="space-y-1">
                    {problems.map(({ token, index }) => (
                      <RouteProblem
                        key={`${token.text}-${index}`}
                        token={token}
                        onRemove={() => removeRouteToken(index)}
                      />
                    ))}
                  </ul>
                </div>
              )}
              {linkAirac && navCycle && linkAirac !== navCycle && (
                <p className="text-warning flex min-w-0 items-start gap-1.5 text-xs">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0">
                    {t('planBuilder.linkAirac', { link: linkAirac, yours: navCycle })}
                  </span>
                </p>
              )}
              {(routeSource || routeNotes.length > 0 || trimmed.length > 0) && (
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  {routeSource && (
                    <Badge
                      variant={routeSource === 'vatsim' ? 'success' : 'cat-blue'}
                      className="text-2xs shrink-0 px-1.5 py-0 font-mono uppercase"
                    >
                      {routeSource}
                    </Badge>
                  )}
                  {(routeNotes.length > 0 || trimmed.length > 0) && (
                    <Badge variant="secondary" className="text-2xs shrink-0 px-1.5 py-0">
                      {t('planBuilder.adjusted')}
                    </Badge>
                  )}
                  <span className="text-muted-foreground min-w-0 flex-1">{adjustedSummary}</span>
                </div>
              )}
              {checks.length > 0 && (
                <div className="space-y-1.5">
                  <span className="xp-label">{t('planBuilder.check')}</span>
                  <ul className="space-y-1">
                    {checks.map(({ token, index }) => (
                      <RouteProblem
                        key={`${token.text}-${index}`}
                        token={token}
                        onRemove={() => removeRouteToken(index)}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </Section>

            {isOpen && ready && departure && arrival && (
              <LightSection
                departure={departure}
                arrival={arrival}
                routePoints={lightRoutePoints}
                eteMinutes={estimateMinutes(distanceNm, cls)}
              />
            )}
          </div>
        </ScrollArea>

        <footer
          className={cn(
            'border-border/30 shrink-0 space-y-2 border-t px-4 py-3',
            (folded || exploreInPanel) && 'hidden'
          )}
        >
          {savedPath && (
            <p className="text-success flex min-w-0 items-center gap-1.5 text-xs" title={savedPath}>
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-mono">
                {t('planBuilder.savedAs', { file: savedPath.split(/[\\/]/).pop() })}
              </span>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant={profileStripOpen ? 'secondary' : 'ghost'}
              size="xs"
              className="max-sm:px-1.5"
              onClick={() => setProfileStripOpen(!profileStripOpen)}
              disabled={!ready}
              aria-pressed={profileStripOpen}
              tooltip={profileStripOpen ? t('profile.hide') : t('profile.show')}
            >
              <Mountain className="h-3.5 w-3.5" />
              <span className="max-sm:hidden">{t('planBuilder.profileShort')}</span>
            </Button>
            <StripToggle className="mr-auto" onDraw={ready ? showOnMap : undefined} />
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                startAtDeparture();
                markVisit({ startSet: true });
              }}
              disabled={!departure}
              tooltip={t('planBuilder.setStart')}
              className="max-sm:px-1.5"
            >
              <PlaneTakeoff className="h-3.5 w-3.5" />
              <span className="max-sm:hidden">{t('planBuilder.setStart')}</span>
            </Button>
            <Button size="xs" onClick={handleSave} disabled={!ready || saving}>
              <Save className="h-3.5 w-3.5" />
              {t('planBuilder.save')}
            </Button>
          </div>
        </footer>
      </div>
      {showExplore && (
        <ExploreFlyout
          docked={!exploreInPanel}
          airports={airports}
          aircraftClass={cls}
          tab={explore}
          onRandomArrival={(icao) => markVisit({ randomArrival: icao })}
          onClose={() => setExplore(null)}
          className={
            exploreInPanel ? 'absolute inset-0' : 'absolute top-0 bottom-0 left-full ml-2 w-80'
          }
        />
      )}
    </div>
  );
}

// Keep unrelated map updates out of the planner tree.
export default memo(FlightPlanBuilder);
