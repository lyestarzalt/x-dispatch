import { memo, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  CloudSun,
  Dices,
  History,
  type LucideIcon,
  RadioTower,
  Route,
} from 'lucide-react';
import { useSendWidgetsBack } from '@/components/Map/hooks/useFrontWidget';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePlanPerformance } from '@/hooks/usePlanPerformance';
import { cruiseAltitudeFor, useRouteProfile } from '@/hooks/useRouteProfile';
import { useUnits } from '@/hooks/useUnits';
import { findAirport } from '@/lib/airports/xplaneCode';
import { formatDuration } from '@/lib/flightRecorder/format';
import { suggestAlternate } from '@/lib/flightplan/builder/alternate';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import { estimateMinutes } from '@/lib/flightplan/builder/geometry';
import { routeSteps, stepStatuses } from '@/lib/flightplan/builder/stepClimbs';
import { timeZoneAt } from '@/lib/flightplan/departureTime';
import { planWebLink } from '@/lib/nativeShell/appUrl';
import { fuelTypeOfClass } from '@/lib/performance';
import type { NauticalMiles } from '@/lib/utils/geomath';
import { cn } from '@/lib/utils/helpers';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { useTrackFeatureOpened } from '@/queries';
import { useLoadingStatus } from '@/queries/useAppQuery';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { type ExploreTab, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { AircraftPicker } from './AircraftPicker';
import { toEndpoint } from './AirportPicker';
import { CruiseStat } from './CruiseStat';
import { ArrivalSection, DepartureSection } from './EndpointSections';
import { EnrouteSection } from './EnrouteSection';
import { FuelStat } from './FuelStat';
import { LightSection } from './LightSection';
import { LandingTime, TakeoffTime } from './PlanTimes';
import { PlannerFooter } from './PlannerFooter';
import { PlannerHeader } from './PlannerHeader';
import { PlannerRail } from './PlannerRail';
import { RouteEnd } from './RouteEnd';
import { SimbriefPane } from './SimbriefPane';
import { Stat } from './Stat';
import { ExploreFlyout } from './explore/ExploreFlyout';
import { useCruisePlanning } from './hooks/useCruisePlanning';
import { usePlanFuel } from './hooks/usePlanFuel';
import { usePlanLoad } from './hooks/usePlanLoad';
import { usePlanProcedures } from './hooks/usePlanProcedures';
import { usePlanTakeoff } from './hooks/usePlanTakeoff';
import { usePlanVisit } from './hooks/usePlanVisit';

const RESOLVE_DEBOUNCE_MS = 400;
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
  const units = useUnits();
  const isOpen = usePlanBuilderStore((s) => s.isOpen);
  useTrackFeatureOpened('flight_plan_builder', isOpen);
  const panel = usePlanBuilderStore((s) => s.panel);
  const setPanel = usePlanBuilderStore((s) => s.setPanel);
  const folded = panel === 'rail' || foldForSpace;
  // Compact: a read-out of the plan for flying, sized to its content. Only the swap stays.
  const compact = panel === 'half';
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  // A plan loaded by code alone (a file, a link) knows no airport names; the list does.
  const airportName = useCallback((icao: string) => findAirport(airports, icao)?.name, [airports]);
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const status = usePlanBuilderStore((s) => s.status);
  const result = usePlanBuilderStore((s) => s.result);
  const alternate = usePlanBuilderStore((s) => s.alternate ?? null);
  const setAlternate = usePlanBuilderStore((s) => s.setAlternate);
  const swapEndpoints = usePlanBuilderStore((s) => s.swapEndpoints);
  // The cycle of the nav data in use, "2611"; null while it loads or when unknown.
  const navCycle = useLoadingStatus().data?.status.sources?.global.cycle ?? null;
  const setCruiseAltitude = usePlanBuilderStore((s) => s.setCruiseAltitude);
  const adjustCruiseAltitude = usePlanBuilderStore((s) => s.adjustCruiseAltitude);
  const resolve = usePlanBuilderStore((s) => s.resolve);
  const mapPlan = useFlightPlanStore((s) => s.fmsData);
  const explore = usePlanBuilderStore((s) => s.explore);
  const setExplore = usePlanBuilderStore((s) => s.setExplore);
  const showExplore = explore !== null && !folded;
  const exploreInPanel = showExplore && inlineExplore;
  const simbriefPane = usePlanBuilderStore((s) => s.simbriefPane) && !folded;
  // The plan's own header, body and footer step aside for a pane shown in their place.
  const covered = folded || exploreInPanel || simbriefPane;

  const markVisit = usePlanVisit(isOpen);
  const procedures = usePlanProcedures(isOpen);
  const { sids, stars, approachChoices } = procedures;
  const plannerSettings = useSettingsStore((s) => s.planner);
  const { aircraft, builtin, pilotProfile, measured, perf, cls } = usePlanPerformance();
  const {
    crossing,
    natFeed,
    cruiseIssue,
    selectedTrack,
    handleAutoRoute,
    handlePickTrack,
    handleAircraftChange,
  } = useCruisePlanning({ isOpen, procedures, cls, markVisit });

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

  // An alternate is suggested once per arrival; the user can still pick another.
  const suggestAlt = plannerSettings.suggestAlternate;
  const alternateMaxNm = plannerSettings.alternateMaxNm;
  useEffect(() => {
    if (!suggestAlt || !arrival || alternate !== null) return;
    const pick = suggestAlternate(airports, arrival, departure?.icao ?? null, cls, alternateMaxNm);
    if (pick) setAlternate(toEndpoint(pick));
  }, [
    suggestAlt,
    alternateMaxNm,
    airports,
    arrival,
    alternate,
    departure?.icao,
    cls,
    setAlternate,
  ]);

  const distanceNm = result?.distanceNm ?? 0;
  const ready = status === 'ready' && result !== null;
  const takeoff = usePlanTakeoff(departure);
  const arrivalZone = useMemo(
    () => (arrival ? timeZoneAt(arrival.latitude, arrival.longitude) : 'UTC'),
    [arrival]
  );
  const { fuel, wind } = usePlanFuel(
    perf,
    ready ? (mapPlan ?? undefined) : undefined,
    airports,
    mapPlan ? cruiseAltitudeFor(mapPlan, cruiseAltitudeFt) : null,
    arrival,
    alternate,
    plannerSettings.windsAloft,
    takeoff.takeoffMs
  );
  // What became of each step filed in the route, on the profile the strip draws.
  const { profile: mapProfile } = useRouteProfile(airports);
  const filedSteps = useMemo(() => routeSteps(routeText).length, [routeText]);
  const planStepStatuses = useMemo(
    () =>
      ready
        ? stepStatuses(filedSteps, mapPlan?.stepClimbs ?? [], mapProfile?.ignoredSteps ?? [])
        : [],
    [ready, filedSteps, mapPlan, mapProfile]
  );
  const { weights, loadFuel, otherSetupAircraft } = usePlanLoad(aircraft, fuel, builtin);
  const navLogVias = useMemo(() => (mapPlan?.waypoints ?? []).map((w) => w.via), [mapPlan]);
  // The profile's own time when there is one, else the class's flat estimate.
  const eteMinutes = fuel ? fuel.tripMinutes : estimateMinutes(distanceNm, cls);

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

  // The web address of this plan anyone can click, in Discord too.
  const shareLink = planWebLink({
    from: departure?.icao,
    to: arrival?.icao,
    via: routeText,
    airac: navCycle,
  });

  if (!isOpen) return null;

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
        <PlannerRail
          hidden={!folded}
          onExpand={() => {
            onActivate();
            if (panel === 'rail') setPanel('full');
          }}
        />
        <PlannerHeader hidden={covered} shareLink={shareLink} />

        <ScrollArea className={cn('min-h-0 flex-1', covered && 'hidden')}>
          <div className="border-border/30 space-y-3 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <RouteEnd
                endpoint={departure}
                fallback={t('planBuilder.departure')}
                nameOf={airportName}
              >
                {departure && arrival && <TakeoffTime takeoff={takeoff} readOnly={compact} />}
              </RouteEnd>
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
              >
                {departure && arrival && ready && (
                  <LandingTime
                    landingMs={takeoff.takeoffMs + eteMinutes * 60_000}
                    zone={arrivalZone}
                  />
                )}
              </RouteEnd>
            </div>

            <div className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
              <Stat
                label={t('planBuilder.distance')}
                value={ready ? units.distance(distanceNm as NauticalMiles) : '—'}
              />
              <Stat
                label={t('planBuilder.ete')}
                value={ready ? formatDuration(eteMinutes * 60) : '—'}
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
              <FuelStat
                label={t('planBuilder.fuel')}
                plan={ready ? fuel : null}
                aircraft={
                  aircraft && {
                    aircraftType: aircraft.icao,
                    name: aircraft.name,
                    usableFuelLbs: aircraft.usableFuelLbs,
                    fuelType: fuelTypeOfClass(cls),
                    recorded: measured?.performance,
                  }
                }
                measured={measured}
                hasProfile={perf !== undefined}
                pilotProfile={pilotProfile !== undefined}
                contingencyPercent={plannerSettings.contingencyPercent}
                alternateIcao={alternate?.icao ?? null}
                source={builtin?.source ?? null}
                profileAltitudeFt={builtin?.cruiseAltitudeFt ?? null}
                wind={wind}
                weights={weights}
                onLoadFuel={loadFuel}
                otherSetupAircraft={otherSetupAircraft}
                vias={navLogVias}
                navLogTitle={t('planBuilder.navLog.subtitle', {
                  departure: departure?.icao ?? '',
                  arrival: arrival?.icao ?? '',
                  type: aircraft?.icao ?? '',
                })}
                takeoffMs={takeoff.takeoffMs}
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
              <AircraftPicker aircraft={aircraft} onChange={handleAircraftChange} />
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
              <DepartureSection airports={airports} sids={sids} />
              <ArrivalSection airports={airports} stars={stars} approaches={approachChoices} />
            </div>

            <EnrouteSection
              markVisit={markVisit}
              navCycle={navCycle}
              crossing={crossing}
              natFeed={natFeed}
              selectedTrack={selectedTrack}
              onAutoRoute={handleAutoRoute}
              onPickTrack={handlePickTrack}
              stepStatuses={planStepStatuses}
              cruiseSpeedKt={perf?.cruise.speedKt ?? null}
            />

            {isOpen && ready && departure && arrival && (
              <LightSection
                departure={departure}
                arrival={arrival}
                routePoints={lightRoutePoints}
                eteMinutes={eteMinutes}
                takeoff={takeoff}
              />
            )}
          </div>
        </ScrollArea>

        <PlannerFooter hidden={covered} ready={ready} markVisit={markVisit} />
        {simbriefPane && <SimbriefPane />}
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
