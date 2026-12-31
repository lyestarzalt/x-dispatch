/**
 * The tower's strip board, shown beside the view from the tower: who is coming to the open
 * airport and who is leaving, from the online network that is switched on. A click on a strip
 * has the tower's binoculars follow that aircraft.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Binoculars, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IcaoCode } from '@/components/ui/icao-code';
import { useUnits } from '@/hooks/useUnits';
import { formatLevel } from '@/lib/flightplan/builder/formatLevel';
import { runwayEndsFromAirport } from '@/lib/flightplan/builder/runways';
import {
  type ArrivalState,
  type DepartureState,
  type TowerStrip,
  firstRouteFix,
  towerBoard,
} from '@/lib/towerView/board';
import {
  type AircraftMotion,
  type AircraftReport,
  glidedPosition,
  motionOf,
  sameReport,
} from '@/lib/trafficModels/glide';
import { cn } from '@/lib/utils/helpers';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import type { NetworkId, NetworkPilot } from '@/types/networkTraffic';
import type { Meters } from '@/types/units';
import { type WidgetPosition, useDragPosition } from '../hooks/useDragPosition';
import type { MapRef } from '../hooks/useMapSetup';
import { aimTowerView } from '../utils/towerView';

/** The states in which an aircraft has the runway or is about to: the ones to look at first. */
const ON_THE_RUNWAY: ReadonlySet<ArrivalState | DepartureState> = new Set([
  'final',
  'landing',
  'rolling',
]);
const STANDING: ReadonlySet<ArrivalState | DepartureState> = new Set([
  'parked',
  'atStand',
  'airborne',
]);

interface TowerBoardProps {
  mapRef: MapRef;
  network: NetworkId | null;
  pilots: NetworkPilot[];
}

/** One followed pilot's latest report, and how it moves on from it. */
interface Followed {
  report: AircraftReport;
  motion: AircraftMotion;
  heightM: Meters;
}

export default function TowerBoard({ mapRef, network, pilots }: TowerBoardProps) {
  const { t } = useTranslation();
  const on = useMapStore((s) => s.towerViewOn);
  const followId = useMapStore((s) => s.towerFollowId);
  const [saved, setSaved] = useState<WidgetPosition>(null);
  const [folded, setFolded] = useState(false);
  const { stripRef, position, handleMouseDown, handleDoubleClick } = useDragPosition(
    saved,
    setSaved
  );
  const airport = useAppStore((s) => s.selectedAirportData);
  const tower = useMapStore((s) =>
    airport ? s.atcStaffing[airport.id]?.stations.find((station) => station.role === 'TWR') : null
  );
  const board = useMemo(() => {
    if (!on || !airport) return null;
    return towerBoard(pilots, {
      icao: airport.id,
      latitude: airport.latitude,
      longitude: airport.longitude,
      runwayEnds: runwayEndsFromAirport(airport),
    });
  }, [on, airport, pilots]);

  // The followed pilot's reports, kept from one poll to the next so it glides between them.
  const followed = useRef<Followed | null>(null);
  const followedPilot = followId === null ? null : (pilots.find((p) => p.id === followId) ?? null);
  const elevationFt = airport?.elevation ?? 0;
  useEffect(() => {
    if (!followedPilot) {
      followed.current = null;
      return;
    }
    const report: AircraftReport = {
      latitude: followedPilot.latitude,
      longitude: followedPilot.longitude,
      heading: followedPilot.headingDeg,
      groundspeedKts: followedPilot.groundspeedKts,
      atMs: Date.now(),
    };
    const before = followed.current;
    const heightM = followedPilot.onGround
      ? 0
      : Math.max(0, followedPilot.altitudeFt - elevationFt) * METERS_PER_FOOT;
    followed.current =
      before && sameReport(before.report, report)
        ? { ...before, heightM }
        : { report, motion: motionOf(before?.report ?? null, report), heightM };
  }, [followedPilot, elevationFt]);

  // The binoculars go to the strip that was clicked, and come back with a drag on the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !on) return;
    if (followId === null) {
      aimTowerView(map, null);
      return;
    }
    aimTowerView(
      map,
      (atMs) => {
        const at = followed.current;
        return at ? { ...glidedPosition(at.report, at.motion, atMs), heightM: at.heightM } : null;
      },
      () => {
        const store = useMapStore.getState();
        if (store.towerFollowId === followId) store.followFromTower(null);
      }
    );
  }, [mapRef, on, followId]);

  if (!on || !airport || !board) return null;
  // An arrival at its stand is finished business: the board keeps what is still moving.
  const arrivals = board.arrivals.filter((strip) => strip.state !== 'parked');
  const { departures } = board;
  const empty = arrivals.length === 0 && departures.length === 0;

  return (
    <div
      ref={stripRef}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className={cn(
        // Solid, not blurred glass: the map behind it is redrawn every frame while traffic moves.
        'border-border/50 bg-card z-20 flex w-80 cursor-grab flex-col rounded-lg border text-xs select-none active:cursor-grabbing',
        folded ? '' : 'max-h-[calc(100%-12rem)]',
        position ? 'fixed' : 'absolute top-[var(--map-panel-top,4rem)] left-16'
      )}
      style={position ? { left: position.x, top: position.y } : undefined}
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        <IcaoCode className="text-sm">{airport.id}</IcaoCode>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono">
          {tower ? `${tower.callsign} ${tower.frequency}` : t('towerView.board.unstaffed')}
        </span>
        <span className="text-muted-foreground font-mono whitespace-nowrap">
          {t('towerView.board.counts', {
            arrivals: arrivals.length,
            departures: departures.length,
          })}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="-mr-1.5"
          title={t(folded ? 'towerView.board.unfold' : 'towerView.board.fold')}
          aria-label={t(folded ? 'towerView.board.unfold' : 'towerView.board.fold')}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </Button>
      </div>
      {folded ? null : network === null ? (
        <p className="text-muted-foreground border-border/40 border-t px-3 py-3">
          {t('towerView.board.networkOff')}
        </p>
      ) : empty ? (
        <p className="text-muted-foreground border-border/40 border-t px-3 py-3">
          {t('towerView.board.none')}
        </p>
      ) : (
        <div className="border-border/40 min-h-0 cursor-default overflow-y-auto border-t px-1.5 py-1.5">
          <Bay title={t('towerView.board.arrivals')} strips={arrivals} followId={followId} />
          <Bay title={t('towerView.board.departures')} strips={departures} followId={followId} />
        </div>
      )}
    </div>
  );
}

function Bay({
  title,
  strips,
  followId,
}: {
  title: string;
  strips: TowerStrip[];
  followId: number | null;
}) {
  if (strips.length === 0) return null;
  return (
    <section className="mb-1.5 last:mb-0">
      <h3 className="text-muted-foreground text-2xs px-1.5 pb-0.5 tracking-wider uppercase">
        {title}
      </h3>
      <ul>
        {strips.map((strip) => (
          <li key={strip.pilot.id}>
            <Strip strip={strip} followed={strip.pilot.id === followId} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Strip({ strip, followed }: { strip: TowerStrip; followed: boolean }) {
  const { t } = useTranslation();
  const units = useUnits();
  const { pilot, state } = strip;
  const plan = pilot.flightPlan;
  const arriving = strip.kind === 'arrival';
  // An arrival's strip says where it comes from, a departure's where it goes.
  const other = arriving ? plan?.departure : plan?.arrival;
  const inTheAir = !pilot.onGround;
  const fix = arriving ? null : firstRouteFix(plan?.route ?? '');
  const label = t(followed ? 'towerView.board.stopFollow' : 'towerView.board.follow', {
    callsign: pilot.callsign,
  });
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={followed}
      onClick={() => useMapStore.getState().followFromTower(followed ? null : pilot.id)}
      className={cn(
        'focus-visible:ring-ring w-full rounded-sm border px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:outline-none',
        followed ? 'border-primary/50 bg-primary/10' : 'hover:bg-muted/50 border-transparent'
      )}
    >
      <div className="flex items-baseline gap-1.5">
        <span className="text-foreground font-mono text-sm font-bold">{pilot.callsign}</span>
        <span className="text-muted-foreground text-2xs font-mono">{plan?.aircraft ?? ''}</span>
        {plan?.flightRules === 'VFR' && (
          <span className="text-warning text-2xs font-mono">{plan.flightRules}</span>
        )}
        {followed && <Binoculars className="text-primary h-3 w-3 self-center" />}
        <span
          className={cn(
            'text-2xs ml-auto min-w-0 truncate',
            ON_THE_RUNWAY.has(state)
              ? 'text-warning'
              : STANDING.has(state)
                ? 'text-muted-foreground'
                : 'text-info'
          )}
        >
          {t(`towerView.board.states.${state}`, { runway: strip.runway ?? '' })}
        </span>
      </div>
      <div className="text-muted-foreground text-2xs flex items-baseline gap-2 font-mono whitespace-nowrap">
        {other && <IcaoCode className="text-2xs">{other}</IcaoCode>}
        {pilot.transponder && <span>{pilot.transponder}</span>}
        {!arriving && plan?.cruiseAltitudeFt != null && (
          <span>{formatLevel(plan.cruiseAltitudeFt)}</span>
        )}
        {fix && <span className="min-w-0 truncate">{fix}</span>}
        <span className="ml-auto" />
        {inTheAir && <span>{units.altitude(pilot.altitudeFt)}</span>}
        {(inTheAir || pilot.groundspeedKts >= 1) && (
          <span>{units.speed(pilot.groundspeedKts)}</span>
        )}
        {inTheAir && <span>{units.distance(strip.distanceNm, 0)}</span>}
        {strip.minutesOut !== null && (
          <span className="text-foreground">
            {t('towerView.board.minutes', { count: strip.minutesOut })}
          </span>
        )}
      </div>
    </button>
  );
}
