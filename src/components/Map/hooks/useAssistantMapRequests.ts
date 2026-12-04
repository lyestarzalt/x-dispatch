import { useEffect } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { rampXPlaneIndices } from '@/lib/airports/rampIndex';
import { helipadStartRow, startRunways } from '@/lib/airports/startRunways';
import { type NavLayerSwitch, useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import type { ParsedAirport } from '@/types/apt';
import type { EnrichedFlightPlan } from '@/types/fms';
import type { NavLayerVisibility } from '@/types/layers';
import type { useAirportInteractions } from './useAirportInteractions';
import type { MapRef } from './useMapSetup';
import type { usePinDrop } from './usePinDrop';

type AirportInteractions = ReturnType<typeof useAirportInteractions>;

interface UseAssistantMapRequestsOptions {
  mapRef: MapRef;
  selectedAirportData: ParsedAirport | null;
  selectGateAsStart: AirportInteractions['selectGateAsStart'];
  selectRunwayEndAsStart: AirportInteractions['selectRunwayEndAsStart'];
  selectHelipadAsStart: AirportInteractions['selectHelipadAsStart'];
  placeAtCoordinates: ReturnType<typeof usePinDrop>['placeAtCoordinates'];
  toggleNavLayer: (layer: keyof NavLayerVisibility) => void;
  fitPlan: (map: maplibregl.Map, plan: EnrichedFlightPlan) => void;
}

/**
 * Requests that reach the map through the app store, from deep links and AI assistants: a
 * start position, a layer switch, a camera move. Each branch calls what a click calls, so the
 * result is the one the pilot would get.
 */
export function useAssistantMapRequests({
  mapRef,
  selectedAirportData,
  selectGateAsStart,
  selectRunwayEndAsStart,
  selectHelipadAsStart,
  placeAtCoordinates,
  toggleNavLayer,
  fitPlan,
}: UseAssistantMapRequestsOptions): void {
  const pendingStartRunway = useAppStore((s) => s.pendingStartRunway);
  const clearPendingStartRunway = useAppStore((s) => s.clearPendingStartRunway);
  const pendingStartGate = useAppStore((s) => s.pendingStartGate);
  const clearPendingStartGate = useAppStore((s) => s.clearPendingStartGate);
  const pendingMapCommand = useAppStore((s) => s.pendingMapCommand);
  const navVisibility = useMapStore((s) => s.navVisibility);

  // A link asked for a runway end as the start position; resolved once that
  // airport's apt.dat is loaded, dropped when the runway is not there.
  useEffect(() => {
    if (!pendingStartRunway || !selectedAirportData) return;
    if (selectedAirportData.id.toUpperCase() !== pendingStartRunway.icao) return;
    const runways = startRunways(selectedAirportData);
    for (let i = 0; i < runways.length; i++) {
      const ends = runways[i]!.ends;
      for (let j = 0; j < ends.length; j++) {
        const end = ends[j]!;
        if (end.name.toUpperCase() !== pendingStartRunway.runway) continue;
        selectRunwayEndAsStart({
          name: end.name,
          latitude: end.latitude,
          longitude: end.longitude,
          index: i * 2 + j,
          xplaneIndex: `${runways[i]!.startRow ?? i}_${j}`,
        });
        clearPendingStartRunway();
        return;
      }
    }
    clearPendingStartRunway();
  }, [pendingStartRunway, selectedAirportData, selectRunwayEndAsStart, clearPendingStartRunway]);

  // An assistant asked for a gate as the start position. Selecting the gate
  // that is already the start would clear it, so that case is left alone.
  useEffect(() => {
    if (!pendingStartGate || !selectedAirportData) return;
    if (selectedAirportData.id.toUpperCase() !== pendingStartGate.icao) return;
    const gate = selectedAirportData.startupLocations[pendingStartGate.index];
    const current = useAppStore.getState().startPosition;
    const alreadyChosen = current?.type === 'ramp' && current.index === pendingStartGate.index;
    if (gate && !alreadyChosen) {
      selectGateAsStart({
        name: gate.name,
        latitude: gate.latitude,
        longitude: gate.longitude,
        heading: gate.heading,
        index: pendingStartGate.index,
        xplaneIndex: rampXPlaneIndices(selectedAirportData.startupLocations)[
          pendingStartGate.index
        ],
      });
    }
    clearPendingStartGate();
  }, [pendingStartGate, selectedAirportData, selectGateAsStart, clearPendingStartGate]);

  useEffect(() => {
    const command = pendingMapCommand;
    const map = mapRef.current;
    if (!command || !map) return;
    useAppStore.getState().clearPendingMapCommand();
    switch (command.kind) {
      case 'startHelipad': {
        const helipad = selectedAirportData?.helipads[command.index];
        if (!selectedAirportData || !helipad) return;
        if (selectedAirportData.id.toUpperCase() !== command.icao) return;
        // Selecting the helipad that is already the start would clear it.
        const current = useAppStore.getState().startPosition;
        if (current?.isHelipad && current.index === command.index) return;
        selectHelipadAsStart({
          name: helipad.name,
          latitude: helipad.latitude,
          longitude: helipad.longitude,
          heading: helipad.heading,
          index: command.index,
          xplaneIndex: `${helipadStartRow(helipad, command.index, selectedAirportData)}_0`,
        });
        return;
      }
      case 'startPin':
        void placeAtCoordinates(command.latitude, command.longitude, {
          heading: command.heading,
        });
        return;
      case 'navLayers':
        for (const layer of Object.keys(command.layers) as NavLayerSwitch[]) {
          if (command.layers[layer] !== navVisibility[layer]) toggleNavLayer(layer);
        }
        return;
      case 'viewPlan': {
        const plan = useFlightPlanStore.getState().fmsData;
        if (plan) fitPlan(map, plan);
        return;
      }
      case 'viewPosition':
        map.flyTo({
          center: [command.longitude, command.latitude],
          zoom: command.zoom,
          duration: 1500,
        });
        return;
    }
  }, [
    pendingMapCommand,
    mapRef,
    selectedAirportData,
    selectHelipadAsStart,
    placeAtCoordinates,
    navVisibility,
    toggleNavLayer,
    fitPlan,
  ]);
}
