import { useCallback, useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import type { EnrichedFlightPlan, FlightPlanChip } from '@/types/fms';
import { addFlightPlanLayer, fitMapToFlightPlan, removeFlightPlanLayer } from '../layers';
import type { MapRef } from './useMapSetup';

export interface FlightPlanCamera {
  /** Fit the whole plan into the map area that the panels leave visible. */
  fitPlan: (map: maplibregl.Map, plan: EnrichedFlightPlan) => void;
  /**
   * Refit the loaded plan when the pilot has not moved the camera since the last fit.
   * Returns true when the camera moved.
   */
  refitPlanIfUntouched: (map: maplibregl.Map) => boolean;
  /** A chip on the flight plan bar: fly to the fix, or open the airport. */
  handleWaypointClick: (chip: FlightPlanChip) => void;
}

/**
 * The loaded plan on the map and the camera moves it asks for: one fit per plan file, a fly-to
 * per selected waypoint, and a refit when a panel changes the map area while the view is still
 * the fitted one.
 */
export function useFlightPlanCamera(mapRef: MapRef): FlightPlanCamera {
  const fmsData = useFlightPlanStore((s) => s.fmsData);
  const selectedWaypointIndex = useFlightPlanStore((s) => s.selectedWaypointIndex);
  const planFileName = useFlightPlanStore((s) => s.fileName);
  // Only a different plan moves the camera. The builder republishes the same plan on every
  // SID, STAR, runway or route edit under an unchanged name, and the view has to stay put.
  const fittedPlanRef = useRef<string | null>(null);
  // True from a plan fit until the camera moves for any other reason, a drag or zoom by the
  // pilot or a fly-to of its own (an airport click opens a panel, which must not snap the view
  // back to the plan). While it holds, a panel opening or closing refits the plan to the map
  // area that is left.
  const planFitUntouchedRef = useRef(false);
  const planFitMovingRef = useRef(false);

  const fitPlan = useCallback((map: maplibregl.Map, plan: EnrichedFlightPlan) => {
    planFitMovingRef.current = true;
    try {
      fitMapToFlightPlan(map, plan); // fires movestart synchronously
    } finally {
      planFitMovingRef.current = false;
    }
    planFitUntouchedRef.current = true;
  }, []);

  const refitPlanIfUntouched = useCallback(
    (map: maplibregl.Map) => {
      const plan = useFlightPlanStore.getState().fmsData;
      if (!plan || !planFitUntouchedRef.current) return false;
      fitPlan(map, plan);
      return true;
    },
    [fitPlan]
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onMoveStart = () => {
      if (!planFitMovingRef.current) planFitUntouchedRef.current = false;
    };
    map.on('movestart', onMoveStart);
    return () => {
      map.off('movestart', onMoveStart);
    };
  }, [mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (fmsData) {
      addFlightPlanLayer(map, fmsData);
      if (planFileName !== fittedPlanRef.current) {
        fitPlan(map, fmsData);
        fittedPlanRef.current = planFileName;
      }
    } else {
      removeFlightPlanLayer(map);
      fittedPlanRef.current = null;
    }
  }, [mapRef, fmsData, planFileName, fitPlan]);

  // Fly to selected waypoint
  useEffect(() => {
    const map = mapRef.current;
    if (!map || selectedWaypointIndex === null || !fmsData) return;

    const wp = fmsData.waypoints[selectedWaypointIndex];
    if (wp) {
      map.flyTo({
        center: [wp.longitude, wp.latitude],
        zoom: 10,
        duration: 1500,
      });
    }
  }, [mapRef, selectedWaypointIndex, fmsData]);

  const handleWaypointClick = useCallback(
    (chip: FlightPlanChip) => {
      // Clicking a departure or arrival chip jumps to that airport's layout
      // and re-uses the same channel as deep links / SimBrief. The pending
      // selection effect frames the airport, so no flyTo here for these.
      if ((chip.type === 'departure' || chip.type === 'arrival') && chip.id) {
        useAppStore.getState().requestSelectAirport(chip.id);
        return;
      }
      if (chip.latitude !== undefined && chip.longitude !== undefined) {
        mapRef.current?.flyTo({
          center: [chip.longitude, chip.latitude],
          zoom: 10,
          duration: 1500,
        });
      }
    },
    [mapRef]
  );

  return { fitPlan, refitPlanIfUntouched, handleWaypointClick };
}
