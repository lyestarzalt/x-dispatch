import { useCallback, useEffect, useRef } from 'react';
import { findAirport } from '@/lib/airports/xplaneCode';
import { airportBoundsHaveArea, getAirportBounds } from '@/lib/utils/geomath/airportBounds';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import type { ParsedAirport } from '@/types/apt';
import type { LayerVisibility } from '@/types/layers';
import { bringNetworkOverlaysToTop } from '../layers/dynamic/networkOverlayOrder';
import { useAirportRenderer } from './useAirportRenderer';
import type { MapRef } from './useMapSetup';

/** How long the camera takes to fly to a selected airport. */
const AIRPORT_FLIGHT_MS = 1200;

export interface AirportSelection {
  /** A click on an airport dot: draw it, select it and frame it. */
  handleAirportClick: (icao: string, coords: [number, number]) => Promise<void>;
  /** An in-app select (search, flight plan chip, deep link): the same, from the airport list. */
  selectAirport: (airport: Airport) => Promise<void>;
  /** Fly the camera to the airport's layout: camera only. */
  frameAirport: (parsedAirport: ParsedAirport, center: [number, number]) => void;
  /**
   * Fly to the airport whose flight waits for the panel's padding. Called by the padding hook;
   * returns true when the camera moved.
   */
  framePendingAirport: () => boolean;
}

interface UseAirportSelectionOptions {
  mapRef: MapRef;
  airports: Airport[];
  layerVisibility: LayerVisibility;
}

/**
 * Opening an airport: drawing its apt.dat layers, selecting it in the store, framing it, and
 * the store requests that ask for the same (jump-to-airport, recenter).
 */
export function useAirportSelection({
  mapRef,
  airports,
  layerVisibility,
}: UseAirportSelectionOptions): AirportSelection {
  const {
    renderAirport,
    setLayerVisibility: applyLayerVisibility,
    startAnimations,
    stopAnimations,
  } = useAirportRenderer(mapRef);

  const airportsRef = useRef(airports);
  const layerVisibilityRef = useRef(layerVisibility);
  useEffect(() => {
    airportsRef.current = airports;
  });

  useEffect(() => {
    layerVisibilityRef.current = layerVisibility;
    // Push the change straight to the map. Without this, visibility was only
    // applied inside selectAirport, so toggling a layer did nothing until the
    // airport was re-selected.
    applyLayerVisibility(layerVisibility);
  }, [layerVisibility, applyLayerVisibility]);

  // Frame an airport using the runway-endpoint bounding box rather than a
  // fixed-zoom flyTo. Big airports zoom out enough to show the whole layout;
  // tiny strips stay close (capped by maxZoom). For heliports/no-runway
  // airports the bounds are degenerate, so fall back to a flyTo with a
  // sensible zoom. Used on select and when the panel asks to recenter.
  const frameAirport = useCallback(
    (parsedAirport: ParsedAirport, center: [number, number]) => {
      const map = mapRef.current;
      if (!map) return;
      const bounds = getAirportBounds(parsedAirport, center);
      if (airportBoundsHaveArea(bounds)) {
        // Compute the camera fitBounds would land on, then lower the
        // minzoom of every airport-detail layer to match. Big airports
        // (KCVG, LFPG) fit at zoom ~11; default detail layers gate at
        // 14 and would stay invisible at the framed view. Lowering
        // minzoom dynamically per-airport means details are always
        // visible at the chosen frame, regardless of airport size.
        const camera = map.cameraForBounds(bounds, { padding: 80, maxZoom: 15 });
        const targetZoom = camera?.zoom ?? 13;
        const detailMinZoom = Math.max(0, targetZoom - 0.5);
        const styleLayers = map.getStyle().layers ?? [];
        for (const layer of styleLayers) {
          if (!layer.id.startsWith('airport-')) continue;
          if (layer.id === 'airport-labels') continue; // world layer
          const currentMin = (layer as { minzoom?: number }).minzoom ?? 0;
          if (currentMin > detailMinZoom) {
            const currentMax = (layer as { maxzoom?: number }).maxzoom ?? 24;
            map.setLayerZoomRange(layer.id, detailMinZoom, currentMax);
          }
        }
        map.fitBounds(bounds, { padding: 80, duration: AIRPORT_FLIGHT_MS, maxZoom: 15 });
      } else {
        map.flyTo({ center, zoom: 14, duration: AIRPORT_FLIGHT_MS });
      }
    },
    [mapRef]
  );

  // A select that opens the airport panel flies once the panel's padding is on the map, so
  // the flight lands in the part of the map the panel leaves visible instead of gliding into
  // the padding after landing. The store update commits the panel synchronously and the dock
  // observer in `useMapPadding` reports the padding in the same task, through
  // `framePendingAirport`; should the layout not change after all, the camera flies two
  // frames later.
  const pendingFrameRef = useRef<{ airport: ParsedAirport; center: [number, number] } | null>(null);
  const selectAndFrame = useCallback(
    (icao: string, parsedAirport: ParsedAirport, center: [number, number], isCustom?: boolean) => {
      const state = useAppStore.getState();
      const opensPanel = state.showSidebar && state.selectedAirportData === null;
      state.selectAirport(icao, parsedAirport, isCustom);
      if (!opensPanel) {
        frameAirport(parsedAirport, center);
        return;
      }
      const pending = { airport: parsedAirport, center };
      pendingFrameRef.current = pending;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (pendingFrameRef.current !== pending) return;
          pendingFrameRef.current = null;
          frameAirport(parsedAirport, center);
        })
      );
    },
    [frameAirport]
  );

  const framePendingAirport = useCallback(() => {
    const pending = pendingFrameRef.current;
    if (!pending) return false;
    pendingFrameRef.current = null;
    frameAirport(pending.airport, pending.center);
    return true;
  }, [frameAirport]);

  /** Draw, select and frame one airport; false when its apt.dat could not be loaded. */
  const openAirport = useCallback(
    async (icao: string, center: [number, number], isCustom?: boolean) => {
      useMapStore.getState().setSelectedFeature(null);
      const parsedAirport = await renderAirport(icao, center);
      if (!parsedAirport) return false;
      selectAndFrame(icao, parsedAirport, center, isCustom);
      setTimeout(() => {
        startAnimations();
        applyLayerVisibility(layerVisibilityRef.current);
        // Bring network layers to top after airport rendering
        if (mapRef.current) bringNetworkOverlaysToTop(mapRef.current);
      }, 100);
      return true;
    },
    [mapRef, renderAirport, selectAndFrame, startAnimations, applyLayerVisibility]
  );

  const handleAirportClick = useCallback(
    async (icao: string, coords: [number, number]) => {
      try {
        const entry = findAirport(airportsRef.current, icao);
        const opened = await openAirport(icao, coords, entry?.isCustom);
        if (!opened) {
          useAppStore.getState().clearAirport();
          stopAnimations();
        }
      } catch (err) {
        window.appAPI.log.error('Airport click error', err);
      }
    },
    [openAirport, stopAnimations]
  );

  const selectAirport = useCallback(
    async (airport: Airport) => {
      await openAirport(airport.icao, [airport.lon, airport.lat], airport.isCustom);
    },
    [openAirport]
  );

  // The airport panel asked to bring the selected airport back into view: camera
  // only, so the start position and the rendered layers stay as they are.
  const pendingFrameAirport = useAppStore((s) => s.pendingFrameAirport);
  useEffect(() => {
    if (!pendingFrameAirport) return;
    const state = useAppStore.getState();
    state.clearPendingFrameAirport();
    if (!state.selectedICAO || !state.selectedAirportData) return;
    const airport = findAirport(airportsRef.current, state.selectedICAO);
    if (airport) frameAirport(state.selectedAirportData, [airport.lon, airport.lat]);
  }, [pendingFrameAirport, frameAirport]);

  // In-app jump-to-airport channel: flight-plan chips, SimBrief panel, deep links and
  // assistants dispatch via appStore.requestSelectAirport(icao); resolved and cleared here.
  const pendingAirportSelectionIcao = useAppStore((s) => s.pendingAirportSelectionIcao);
  useEffect(() => {
    if (!pendingAirportSelectionIcao) return;
    const airport = findAirport(airportsRef.current, pendingAirportSelectionIcao);
    if (airport) void selectAirport(airport);
    // Clear regardless: an ICAO that is not in the list has nothing to do, and a stale
    // pending value must not hang around.
    useAppStore.getState().clearPendingAirportSelection();
  }, [pendingAirportSelectionIcao, selectAirport]);

  return { handleAirportClick, selectAirport, frameAirport, framePendingAirport };
}
