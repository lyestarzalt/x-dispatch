import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CircleStop, Orbit, Route, X } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IcaoCode } from '@/components/ui/icao-code';
import { Progress } from '@/components/ui/progress';
import { useUnits } from '@/hooks/useUnits';
import { findAirport } from '@/lib/airports/xplaneCode';
import { canPlanFromPilot, openPlannerForPilot } from '@/lib/networkTraffic/planFromPilot';
import { flightProgress } from '@/lib/networkTraffic/progress';
import type { Degrees, Feet, NauticalMiles } from '@/lib/utils/geomath';
import { cn } from '@/lib/utils/helpers';
import type { Knots } from '@/lib/utils/units';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { trackEvent } from '@/queries';
import { useMapStore } from '@/stores/mapStore';
import type { NetworkPilot } from '@/types/networkTraffic';
import { type WidgetPosition, useDragPosition } from '../hooks/useDragPosition';

const PILOT_OFFSET_PX = 14;

interface NetworkPopupProps {
  mapRef: RefObject<maplibregl.Map | null>;
  airports: Airport[];
  pilots: NetworkPilot[];
}

/** Card anchored to a clicked network pilot, refreshed with every poll. */
export default function NetworkPopup({ mapRef, airports, pilots }: NetworkPopupProps) {
  const selection = useMapStore((s) => s.networkSelection);
  // While the map circles this pilot the card is a panel at the side that can be dragged: on
  // the aircraft it would cover what the view is for.
  const viewed = useMapStore(
    (s) =>
      s.networkPilotView !== null &&
      s.networkPilotView.network === s.networkSelection?.network &&
      s.networkPilotView.id === s.networkSelection.id
  );
  // Once viewed up close the card stays that panel until it is closed: back on the aircraft
  // it would land far from where the pilot is looking, and could not be moved.
  const selected = selection ? `${selection.network}:${selection.id}` : null;
  const [dockedFor, setDockedFor] = useState<string | null>(null);
  if (viewed && selected !== dockedFor) setDockedFor(selected);
  if (!selected && dockedFor) setDockedFor(null);
  const pinned = viewed || (selected !== null && dockedFor === selected);
  const setSelection = useMapStore((s) => s.setNetworkSelection);
  const container = useMemo(() => document.createElement('div'), []);
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const resolved = useMemo(
    () =>
      selection
        ? pilots.find((p) => p.network === selection.network && p.id === selection.id)
        : undefined,
    [selection, pilots]
  );
  const position: [number, number] | null = resolved
    ? [resolved.longitude, resolved.latitude]
    : null;
  const positionRef = useRef(position);
  const isOpen = position !== null;

  // Declared before the popup effect so a new popup opens at the current position.
  useEffect(() => {
    positionRef.current = position;
  });

  // A pilot who logged off or an airport whose last controller left.
  useEffect(() => {
    if (selection && !resolved) setSelection(null);
  }, [selection, resolved, setSelection]);

  useEffect(() => () => setSelection(null), [setSelection]);

  useEffect(() => {
    const map = mapRef.current;
    const initial = positionRef.current;
    if (!map || !selection || !isOpen || !initial || pinned) return;
    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: true,
      className: 'network-popup',
      maxWidth: 'none',
      offset: PILOT_OFFSET_PX,
    })
      .setLngLat(initial)
      .setDOMContent(container)
      .addTo(map);
    popupRef.current = popup;
    // A click on another pilot or airport replaces the selection before this popup closes.
    let movingCard = false;
    popup.on('close', () => {
      // Taken down by this effect (the card becomes the side panel), not by the pilot.
      if (movingCard) return;
      if (useMapStore.getState().networkSelection === selection) setSelection(null);
    });
    return () => {
      popupRef.current = null;
      movingCard = true;
      popup.remove();
    };
  }, [selection, isOpen, mapRef, container, setSelection, pinned]);

  const lng = position?.[0];
  const lat = position?.[1];
  useEffect(() => {
    if (lng !== undefined && lat !== undefined) popupRef.current?.setLngLat([lng, lat]);
  }, [lng, lat]);

  // Where the pilot dragged the side panel, kept from one close view to the next.
  const [panelPosition, setPanelPosition] = useState<WidgetPosition>(null);

  if (!resolved) return null;
  const onClose = () => setSelection(null);
  if (pinned) {
    return (
      <ViewPanel position={panelPosition} setPosition={setPanelPosition}>
        <PilotCard pilot={resolved} airports={airports} onClose={onClose} viewing={viewed} />
      </ViewPanel>
    );
  }
  return createPortal(
    <PilotCard pilot={resolved} airports={airports} onClose={onClose} viewing={false} />,
    container
  );
}

/** The card as a panel beside the aircraft being viewed; drag it anywhere on the map. */
function ViewPanel({
  position: saved,
  setPosition,
  children,
}: {
  position: WidgetPosition;
  setPosition: (p: WidgetPosition) => void;
  children: ReactNode;
}) {
  const { stripRef, position, handleMouseDown, handleDoubleClick } = useDragPosition(
    saved,
    setPosition
  );
  return (
    <div
      ref={stripRef}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className={cn(
        'z-20 cursor-grab select-none active:cursor-grabbing',
        // By default down the left of the map, the side the airport panel leaves free.
        position ? 'fixed' : 'absolute top-[var(--map-panel-top,4rem)] left-16'
      )}
      style={position ? { left: position.x, top: position.y } : undefined}
    >
      {children}
    </div>
  );
}

function PilotCard({
  pilot,
  airports,
  onClose,
  viewing,
}: {
  pilot: NetworkPilot;
  airports: Airport[];
  onClose: () => void;
  /** Whether the map is circling this pilot now. */
  viewing: boolean;
}) {
  const { t } = useTranslation();
  const units = useUnits();
  const plan = pilot.flightPlan;
  const airportAt = (icao: string | null | undefined) => {
    const a = findAirport(airports, icao);
    return a ? { latitude: a.lat, longitude: a.lon } : null;
  };
  const progress = flightProgress(pilot, airportAt(plan?.departure), airportAt(plan?.arrival));
  const canPlan = canPlanFromPilot(airports, pilot);
  const subtitle = [plan?.aircraft, pilot.name].filter(Boolean).join(', ');

  const toggleView = () => {
    useMapStore
      .getState()
      .viewNetworkPilot(viewing ? null : { network: pilot.network, id: pilot.id });
  };

  const usePlan = () => {
    if (!openPlannerForPilot(airports, pilot)) return;
    trackEvent('network_plan_used', { network: pilot.network });
    onClose();
  };

  return (
    <Shell>
      <Header
        title={pilot.callsign}
        tag={plan?.flightRules ?? undefined}
        subtitle={subtitle || undefined}
        onClose={onClose}
      />

      {plan?.departure || plan?.arrival ? (
        <div className="mt-2.5">
          <div className="flex items-center justify-between gap-2">
            <IcaoCode className="text-sm">{plan.departure ?? '----'}</IcaoCode>
            <span className="text-muted-foreground text-2xs min-w-0 truncate tracking-wider uppercase">
              {t(`networkPopup.phase.${progress.phase}`)}
            </span>
            <IcaoCode className="text-sm">{plan.arrival ?? '----'}</IcaoCode>
          </div>
          <Progress value={progress.percent ?? 0} className="mt-1.5 h-1" />
          {progress.flownNm !== null && progress.remainingNm !== null && (
            <div className="text-muted-foreground text-2xs mt-1 flex justify-between font-mono tabular-nums">
              <span>
                {t('networkPopup.flown', {
                  distance: units.distance(progress.flownNm as NauticalMiles),
                })}
              </span>
              <span>
                {t('networkPopup.remaining', {
                  distance: units.distance(progress.remainingNm as NauticalMiles),
                })}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="text-muted-foreground mt-2">{t('networkPopup.noFlightPlan')}</div>
      )}

      <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <Row
          label={t('networkPopup.altitude')}
          value={units.altitude(pilot.altitudeFt as Feet)}
          accent
        />
        {plan?.cruiseAltitudeFt !== null && plan?.cruiseAltitudeFt !== undefined && (
          <Row
            label={t('networkPopup.filedAltitude')}
            value={units.altitude(plan.cruiseAltitudeFt as Feet)}
          />
        )}
        <Row
          label={t('networkPopup.groundSpeed')}
          value={units.speed(pilot.groundspeedKts as Knots)}
          accent
        />
        <Row
          label={t('networkPopup.heading')}
          value={units.course(pilot.headingDeg as Degrees, pilot.latitude, pilot.longitude)}
        />
        {plan?.alternate && <Row label={t('networkPopup.alternate')} value={plan.alternate} />}
        {pilot.transponder && <Row label={t('networkPopup.squawk')} value={pilot.transponder} />}
      </dl>

      {plan?.route && (
        <div className="border-border/40 mt-2 border-t pt-2">
          <div className="text-muted-foreground">{t('networkPopup.route')}</div>
          <div className="mt-0.5 max-h-20 overflow-y-auto font-mono break-words">{plan.route}</div>
        </div>
      )}

      <div className="border-border/40 mt-2 border-t pt-2">
        <Button variant="secondary" size="xs" className="w-full" onClick={toggleView}>
          {viewing ? <CircleStop className="h-3.5 w-3.5" /> : <Orbit className="h-3.5 w-3.5" />}
          <span className="truncate">
            {t(viewing ? 'networkPopup.stopView' : 'networkPopup.viewUpClose')}
          </span>
        </Button>
        {viewing && (
          <p className="text-muted-foreground mt-1.5 line-clamp-2">{t('networkPopup.viewHint')}</p>
        )}
      </div>

      {plan?.departure && plan.arrival && (
        <div className="mt-1.5">
          {canPlan ? (
            <Button variant="secondary" size="xs" className="w-full" onClick={usePlan}>
              <Route className="h-3.5 w-3.5" />
              <span className="truncate">{t('networkPopup.useAsPlan')}</span>
            </Button>
          ) : (
            <div className="text-muted-foreground">{t('networkPopup.airportsUnknown')}</div>
          )}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-border/50 bg-card/95 w-72 rounded-lg border p-3 text-xs backdrop-blur-xl">
      {children}
    </div>
  );
}

function Header({
  title,
  tag,
  subtitle,
  onClose,
}: {
  title: string;
  tag?: string;
  subtitle?: string;
  onClose: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-info font-mono text-sm font-bold">{title}</span>
          {tag && (
            <Badge variant="secondary" className="text-2xs px-1.5 py-0 font-mono">
              {tag}
            </Badge>
          )}
        </div>
        {subtitle && <div className="text-muted-foreground truncate">{subtitle}</div>}
      </div>
      <Button variant="ghost" size="icon-xs" className="-mt-1 -mr-1" onClick={onClose}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={accent ? 'text-primary font-mono tabular-nums' : 'font-mono tabular-nums'}>
        {value}
      </dd>
    </>
  );
}
