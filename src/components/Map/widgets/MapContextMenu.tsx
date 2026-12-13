import { type RefObject, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Copy,
  Crosshair,
  ListEnd,
  MapPin,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import type * as maplibregl from 'maplibre-gl';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useUnits } from '@/hooks/useUnits';
import { mapPlanEdit } from '@/lib/flightplan/builder/mapEdit';
import {
  appendToRoute,
  insertIntoRoute,
  nearestLeg,
  removeFromRoute,
} from '@/lib/flightplan/builder/routeEdit';
import { trackEvent } from '@/queries/useAnalytics';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import { useMeasureStore } from '@/stores/measureStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { buildContextPointLabels } from './contextPointLabels';

interface MapContextMenuProps {
  mapRef: RefObject<maplibregl.Map | null>;
  /** Places the Start Anywhere pin at the point (no camera move). */
  onStartHere: (lat: number, lon: number) => void;
}

/**
 * Right-click menu over the map. `useMapContextMenu` (run by the Map
 * component once the map exists) publishes the clicked point to the store;
 * this widget only renders it. A DropdownMenu with a zero-size trigger
 * pinned at the click pixel gives context-menu placement without a second
 * trigger fighting the map for the native event.
 */
export default function MapContextMenu({ mapRef, onStartHere }: MapContextMenuProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const point = useMapStore((s) => s.contextMenuPoint);
  const setContextMenuPoint = useMapStore((s) => s.setContextMenuPoint);

  const labels = useMemo(
    () =>
      point
        ? buildContextPointLabels(point.latitude, point.longitude, point.elevationM, units)
        : null,
    [point, units]
  );

  const handleCopy = useCallback(async () => {
    if (!labels) return;
    trackEvent('context_menu_used', { action: 'copy_coordinates' });
    await window.appAPI.clipboardWrite(labels.coordinates);
    toast.success(t('mapContextMenu.coordinatesCopied'));
  }, [labels, t]);

  const handleCopyIns = useCallback(async () => {
    if (!labels) return;
    trackEvent('context_menu_used', { action: 'copy_ins_coordinates' });
    await window.appAPI.clipboardWrite(labels.ins);
    toast.success(t('mapContextMenu.coordinatesCopied'));
  }, [labels, t]);

  const handleCenter = useCallback(() => {
    if (!point) return;
    trackEvent('context_menu_used', { action: 'center_map' });
    mapRef.current?.easeTo({ center: [point.longitude, point.latitude] });
  }, [mapRef, point]);

  const handleStartHere = useCallback(() => {
    if (!point) return;
    trackEvent('context_menu_used', { action: 'start_here' });
    onStartHere(point.latitude, point.longitude);
  }, [onStartHere, point]);

  const handleMeasure = useCallback(() => {
    if (!point) return;
    trackEvent('context_menu_used', { action: 'measure' });
    useMeasureStore
      .getState()
      .start({ latitude: point.latitude, longitude: point.longitude }, point.snap);
  }, [point]);

  const handleClearMeasurement = useCallback(() => {
    trackEvent('context_menu_used', { action: 'clear_measurement' });
    useMeasureStore.getState().clear();
  }, []);

  const measurePointCount = useMeasureStore((s) => s.line?.points.length ?? 0);
  const handleRemovePoint = useCallback(() => {
    if (point?.measureVertexIndex != null)
      useMeasureStore.getState().removePoint(point.measureVertexIndex);
  }, [point]);

  // The route can be edited here only while the planner's own plan is the one drawn.
  const result = usePlanBuilderStore((s) => s.result);
  const planDeparture = usePlanBuilderStore((s) => s.departure);
  const planArrival = usePlanBuilderStore((s) => s.arrival);
  const planDrawn = useFlightPlanStore((s) => s.fmsData !== null && s.simbriefData === null);
  const enroute = useMemo(() => result?.plan.waypoints.slice(1, -1) ?? [], [result]);
  const editable = planDrawn && result !== null && planDeparture !== null && planArrival !== null;
  const edit = useMemo(
    () => (point ? mapPlanEdit(point, point.snap, editable ? enroute : []) : null),
    [point, editable, enroute]
  );

  const applyRoute = useCallback(
    (text: string | null) => {
      if (text === null) {
        toast.error(t('mapContextMenu.cannotEdit'));
        return;
      }
      void usePlanBuilderStore.getState().editRouteOnMap(text);
    },
    [t]
  );

  const handleAddToPlan = useCallback(() => {
    if (!point || !edit?.token || !planDeparture || !planArrival) return;
    const { routeText } = usePlanBuilderStore.getState();
    const legEnd = nearestLeg(planDeparture, enroute, planArrival, point);
    applyRoute(insertIntoRoute(routeText, enroute, legEnd, edit.token));
  }, [applyRoute, edit, enroute, planArrival, planDeparture, point]);

  const handleAppendToPlan = useCallback(() => {
    if (!edit?.token) return;
    applyRoute(appendToRoute(usePlanBuilderStore.getState().routeText, edit.token));
  }, [applyRoute, edit]);

  const handleRemoveFromPlan = useCallback(() => {
    if (edit?.removeIndex == null) return;
    const { routeText } = usePlanBuilderStore.getState();
    applyRoute(removeFromRoute(routeText, enroute, edit.removeIndex));
  }, [applyRoute, edit, enroute]);

  const handleSetDeparture = useCallback(() => {
    if (!edit?.airport) return;
    const planner = usePlanBuilderStore.getState();
    planner.setDeparture(edit.airport);
    if (!planner.isOpen) planner.open();
  }, [edit]);

  const handleSetArrival = useCallback(() => {
    if (!edit?.airport) return;
    const planner = usePlanBuilderStore.getState();
    planner.setArrival(edit.airport);
    if (!planner.isOpen) planner.open();
  }, [edit]);

  const handleSetAlternate = useCallback(() => {
    if (!edit?.airport) return;
    const planner = usePlanBuilderStore.getState();
    planner.setAlternate(edit.airport);
    if (!planner.isOpen) planner.open();
  }, [edit]);

  if (!point || !labels || !edit) return null;

  return (
    <DropdownMenu open onOpenChange={(open) => !open && setContextMenuPoint(null)}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-0 w-0"
          style={{ left: point.x, top: point.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={0}>
        <DropdownMenuLabel className="font-mono text-xs font-normal">
          <div className="text-foreground">{labels.coordinates}</div>
          {labels.elevation && (
            <div className="text-muted-foreground">
              {t('mapContextMenu.elevation', { value: labels.elevation })}
            </div>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {editable && edit.token && (
          <>
            <DropdownMenuItem onSelect={handleAddToPlan}>
              <Plus />
              {t('mapContextMenu.addToPlan')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleAppendToPlan}>
              <ListEnd />
              {t('mapContextMenu.appendToPlan')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {edit.removeIndex !== null && (
          <>
            <DropdownMenuItem onSelect={handleRemoveFromPlan}>
              <X />
              {t('mapContextMenu.removeFromPlan')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {edit.airport && (
          <>
            <DropdownMenuItem onSelect={handleSetDeparture}>
              <PlaneTakeoff />
              {t('mapContextMenu.setDeparture')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleSetArrival}>
              <PlaneLanding />
              {t('mapContextMenu.setArrival')}
            </DropdownMenuItem>
            {planArrival && (
              <DropdownMenuItem onSelect={handleSetAlternate}>
                <Plane />
                {t('mapContextMenu.setAlternate')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={handleStartHere}>
          <MapPin />
          {t('mapContextMenu.startHere')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleCopy}>
          <Copy />
          {t('mapContextMenu.copyCoordinates')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleCopyIns}>
          <Copy />
          <span className="min-w-0 truncate">{t('mapContextMenu.copyForIns')}</span>
          <DropdownMenuShortcut className="shrink-0 pl-4 font-mono tracking-normal">
            {labels.ins}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={handleMeasure}>
          <Ruler />
          {t('mapContextMenu.measureFromHere')}
        </DropdownMenuItem>
        {point.measureVertexIndex !== null && measurePointCount > 2 && (
          <DropdownMenuItem onSelect={handleRemovePoint}>
            <Trash2 />
            {t('mapContextMenu.removePoint')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={measurePointCount === 0} onSelect={handleClearMeasurement}>
          <Trash2 />
          {t('mapContextMenu.clearMeasurement')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleCenter}>
          <Crosshair />
          {t('mapContextMenu.centerHere')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
