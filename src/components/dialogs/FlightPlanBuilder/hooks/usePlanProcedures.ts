import { useEffect, useMemo, useRef } from 'react';
import { CUSTOM_FINAL_DEFAULT, customApproach } from '@/lib/flightplan/builder/customApproach';
import {
  filedProcedureChoice,
  matchProcedure,
  procedureEntry,
  procedureExit,
  procedureJoins,
  proceduresForRunway,
  suggestProcedures,
} from '@/lib/flightplan/builder/procedures';
import { tokenizeRoute } from '@/lib/flightplan/builder/routeTokens';
import type { RouteToken } from '@/lib/flightplan/builder/types';
import { useAirportProcedures } from '@/queries';
import { useAirportRunways } from '@/queries/useAirportRunways';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { ResolvedProcedure } from '@/types/navigation';

const NO_PROCEDURES: ResolvedProcedure[] = [];

/** The procedures X-Plane's own data has; the same empty list every time there are none. */
function inXPlane(list: readonly unknown[] | undefined): ResolvedProcedure[] {
  const all = (list as ResolvedProcedure[] | undefined) ?? NO_PROCEDURES;
  if (!all.some((p) => p.faaOnly)) return all;
  return all.filter((p) => !p.faaOnly);
}

export interface PlanProcedures {
  sids: ResolvedProcedure[];
  stars: ResolvedProcedure[];
  approaches: ResolvedProcedure[];
  /** The published approaches and, once the arrival runway is known, the pilot's custom final. */
  approachChoices: ResolvedProcedure[];
  /** SID exits and STAR or approach entries for the chosen runways, for the router. */
  joins: ReturnType<typeof procedureJoinsFor>;
  /** Either airport's procedures are still loading. */
  loading: boolean;
}

function procedureJoinsFor(
  sids: ResolvedProcedure[],
  stars: ResolvedProcedure[],
  approaches: ResolvedProcedure[],
  departureRunway: string | undefined,
  arrivalRunway: string | undefined
) {
  return {
    exits: procedureJoins(proceduresForRunway(sids, departureRunway), procedureExit),
    entries: procedureJoins(
      proceduresForRunway(stars.length > 0 ? stars : approaches, arrivalRunway),
      procedureEntry
    ),
  };
}

/**
 * The published procedures of the two airports, and everything the planner does with them on
 * its own: runway geometry for a stored draft, a dispatcher's suggestion for empty slots, the
 * resolved choices for the map, and procedures filed in the route text or a loaded .fms file
 * moved into their pickers.
 */
export function usePlanProcedures(isOpen: boolean): PlanProcedures {
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const routeText = usePlanBuilderStore((s) => s.routeText);
  const status = usePlanBuilderStore((s) => s.status);
  const result = usePlanBuilderStore((s) => s.result);
  const setRunway = usePlanBuilderStore((s) => s.setRunway);
  const setProcedureChoice = usePlanBuilderStore((s) => s.setProcedureChoice);
  const setResolvedProcedures = usePlanBuilderStore((s) => s.setResolvedProcedures);
  const addRouteNote = usePlanBuilderStore((s) => s.addRouteNote);
  const removeRouteToken = usePlanBuilderStore((s) => s.removeRouteToken);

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

  // The custom final is a choice like any approach, but only the pilot picks it: the router
  // and the suggestions below work from the published ones.
  const arrivalEnd = arrival?.runwayEnd;
  const customFinal = arrival?.customFinal;
  const customFinalApproach = useMemo(
    () => (arrivalEnd ? customApproach(arrivalEnd, customFinal ?? CUSTOM_FINAL_DEFAULT) : null),
    [arrivalEnd, customFinal]
  );
  const approachChoices = useMemo(
    () => (customFinalApproach ? [...approaches, customFinalApproach] : approaches),
    [approaches, customFinalApproach]
  );

  // Published joins for the router: SID exits and STAR or approach entries for the chosen
  // runways, so it can pick the procedures along with the airways.
  const joins = useMemo(
    () => procedureJoinsFor(sids, stars, approaches, departure?.runway, arrival?.runway),
    [sids, stars, approaches, departure?.runway, arrival?.runway]
  );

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
  const suggest = useSettingsStore((s) => s.planner.suggestProcedures);
  const approachPreference = useSettingsStore((s) => s.planner.approachPreference);
  useEffect(() => {
    if (!suggest || !isOpen || depLoading || arrLoading) return;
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
      approachPreference,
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
    suggest,
    approachPreference,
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
      approach: matchProcedure(approachChoices, arrival?.approach, arrival?.runway),
    });
  }, [
    sids,
    stars,
    approachChoices,
    departure?.sid,
    departure?.runway,
    arrival?.star,
    arrival?.approach,
    arrival?.runway,
    setResolvedProcedures,
  ]);

  // A SID or STAR filed in the route text belongs in its picker. When the airport publishes
  // it, the planner moves it there and says so under "Adjusted"; otherwise it stays listed as
  // not used, with the reason.
  const ready = status === 'ready' && result !== null;
  const tokens = useMemo(() => result?.tokens ?? [], [result]);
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

  return {
    sids,
    stars,
    approaches,
    approachChoices,
    joins,
    loading: depLoading || arrLoading,
  };
}
