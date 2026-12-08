import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  cruiseBand,
  describeCruiseIssue,
  fitCruiseToBand,
  planIsEastbound,
  procedureFloorFt,
} from '@/lib/flightplan/builder/cruiseAdjust';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import {
  greatCircleNm,
  isEastbound,
  suggestCruiseAltitudeFt,
} from '@/lib/flightplan/builder/geometry';
import {
  cruiseFitsTrack,
  cruiseOnTracks,
  natCrossing,
  offeredTracks,
  trackInRoute,
} from '@/lib/flightplan/builder/trackChoice';
import type { NatDirection } from '@/lib/flightplan/builder/trackChoice';
import type { LevelBand, NatFeed, PlanEndpoint } from '@/lib/flightplan/builder/types';
import type { PlanAircraft } from '@/lib/performance/planAircraft';
import type { NauticalMiles } from '@/lib/utils/geomath';
import { toastError } from '@/lib/utils/toastError';
import { trackEvent, useOceanicTracks } from '@/queries';
import { routerOwnsRoute, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { RangeRingCategory } from '@/types/layers';
import type { PlanProcedures } from './usePlanProcedures';
import type { MarkVisit } from './usePlanVisit';

export interface CruiseIssue {
  text: string;
  /** False for a conflict no cruise can fix: that banner has no Adjust. */
  adjustable: boolean;
}

export interface CruisePlanning {
  /** The North Atlantic crossing the pair makes, if any. */
  crossing: NatDirection | null;
  natFeed: NatFeed | undefined;
  /** Why the cruise is not on a level the airways, procedures and direction allow. */
  cruiseIssue: CruiseIssue | null;
  /** The track the route files, if any. */
  selectedTrack: string | null;
  handleAutoRoute: () => Promise<void>;
  handlePickTrack: (track: string | null) => Promise<void>;
  /** The aircraft class toggle: a new class means a new cruise and, on a routed plan, a new route. */
  handleAircraftChange: (aircraft: PlanAircraft | null) => void;
}

interface UseCruisePlanningOptions {
  isOpen: boolean;
  procedures: PlanProcedures;
  /** The class planned for: the pilot's pick, or the one that fits the aircraft in the sim. */
  cls: RangeRingCategory;
  markVisit: MarkVisit;
}

/**
 * The cruise level and the auto-router together: the level the app suggests, the route it
 * builds for a new pair, and routing again when the level or the class changes a routed plan.
 */
export function useCruisePlanning({
  isOpen,
  procedures: { joins, loading: proceduresLoading },
  cls,
  markVisit,
}: UseCruisePlanningOptions): CruisePlanning {
  const { t } = useTranslation();
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const cruiseAltitudeFt = usePlanBuilderStore((s) => s.cruiseAltitudeFt);
  const status = usePlanBuilderStore((s) => s.status);
  const result = usePlanBuilderStore((s) => s.result);
  const procedureChoices = usePlanBuilderStore((s) => s.procedures);
  const autoRouting = usePlanBuilderStore((s) => s.autoRouting);
  const autoRoutedText = usePlanBuilderStore((s) => s.autoRoutedText);
  const trackRequest = usePlanBuilderStore((s) => s.trackRequest);
  const clearTrackRequest = usePlanBuilderStore((s) => s.clearTrackRequest);
  const setCruiseAltitude = usePlanBuilderStore((s) => s.setCruiseAltitude);
  const setPlanAircraft = usePlanBuilderStore((s) => s.setPlanAircraft);
  const autoRoute = usePlanBuilderStore((s) => s.autoRoute);
  const autoRouteNewPlan = useSettingsStore((s) => s.planner.autoRouteNewPlan);
  const maxCruiseFt = useSettingsStore((s) => s.planner.maxCruiseAltitudeFt);
  const ready = status === 'ready' && result !== null;
  const distanceNm = result?.distanceNm ?? 0;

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
    let suggested = suggestCruiseAltitudeFt(distanceNm, cls, eastbound, maxCruiseFt);
    if (crossing)
      suggested = cruiseOnTracks(suggested, offeredTracks(natFeed, crossing), eastbound);
    if (band) suggested = fitCruiseToBand(suggested, band, eastbound);
    return suggested;
  };

  // A new pair of airports with nothing typed gets an airway route straight away, once per pair,
  // so clearing the field on purpose stays cleared. Waits for the procedures so joins are known.
  // The router picks airways for the cruise level, so a missing cruise is guessed from the
  // great-circle distance first; routing at the router's own default would favour the lower
  // airways and leave a jet flagged on every one of them.
  const autoRoutedPair = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !departure || !arrival || routeText !== '') return;
    if (proceduresLoading) return;
    const pair = `${departure.icao}-${arrival.icao}`;
    if (autoRoutedPair.current === pair) return;
    if (cruiseAltitudeFt === null) {
      // A crossing waits for the track message, like the procedures, so the cruise fits it.
      if (crossing && natFeed === undefined) return;
      setCruiseAltitude(suggestCruise(departure, arrival, greatCircleNm(departure, arrival)));
      return;
    }
    autoRoutedPair.current = pair;
    // Settings → Flight planner can leave a new plan's route empty for the pilot to type.
    if (!autoRouteNewPlan) return;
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
    maxCruiseFt,
    autoRouteNewPlan,
    setCruiseAltitude,
    autoRoute,
    joins,
    proceduresLoading,
  ]);

  // Why the cruise is not on a level the airways, procedures and direction allow. Two airways
  // that never share a level are a conflict no cruise can fix, so that banner has no Adjust.
  const cruiseIssue = useMemo<CruiseIssue | null>(() => {
    if (!ready || !result || !departure || !arrival) return null;
    const band = cruiseBand(result.levels, procedureFloorFt(procedureChoices));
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
  }, [ready, result, departure, arrival, cruiseAltitudeFt, procedureChoices, t]);

  // Cruise is picked for the user from distance, aircraft class and direction of flight,
  // inside what the resolved route allows.
  useEffect(() => {
    if (!ready || !result || !departure || !arrival || cruiseAltitudeFt !== null) return;
    if (crossing && natFeed === undefined) return;
    const band = cruiseBand(result.levels, procedureFloorFt(procedureChoices));
    setCruiseAltitude(suggestCruise(departure, arrival, distanceNm, band));
    // suggestCruise is rebuilt every render from values that are all listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    result,
    procedureChoices,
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
  }, [cruiseAltitudeFt, autoRouting, autoRoute, joins, markVisit]);

  // A new aircraft brings a new class and cruise, so the router's route follows it.
  const handleAircraftChange = useCallback(
    (aircraft: PlanAircraft | null) => {
      setPlanAircraft(aircraft);
      rerouteAfterCruise.current = autoRouting || routerOwnsRoute({ routeText, autoRoutedText });
    },
    [setPlanAircraft, autoRouting, routeText, autoRoutedText]
  );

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

  return {
    crossing,
    natFeed,
    cruiseIssue,
    selectedTrack,
    handleAutoRoute,
    handlePickTrack,
    handleAircraftChange,
  };
}
