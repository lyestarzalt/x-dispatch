import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import FlightPlanBuilder from '@/components/dialogs/FlightPlanBuilder';
import AirportInfoPanel from '@/components/layout/AirportInfoPanel';
import FlightInfoPanel from '@/components/layout/FlightInfoPanel';
import FlightPlanBar from '@/components/layout/FlightPlanBar';
import ProfileStrip from '@/components/layout/ProfileStrip';
import Toolbar from '@/components/layout/Toolbar';
import { NAV_GLOBAL_LOADING } from '@/config/navLayerConfig';
import { useRouteTerrain } from '@/hooks/useRouteProfile';
import { rampXPlaneIndices } from '@/lib/airports/rampIndex';
import { helipadStartRow, startRunways } from '@/lib/airports/startRunways';
import { getBasemapTheme } from '@/lib/map/basemapTheme';
import { terrainShadingAllowed } from '@/lib/map/terrainShading';
import { resolveMapStyleArg } from '@/lib/map/tileUrlToStyle';
import { airportBoundsHaveArea, getAirportBounds } from '@/lib/utils/geomath/airportBounds';
import { Airport } from '@/lib/xplaneServices/dataService';
import {
  trackEvent,
  useFlightRecorderStream,
  usePlaneStateStream,
  useUsageTracking,
  useVatsimSectorQuery,
} from '@/queries';
import { useNavDataQuery } from '@/queries/useNavDataQuery';
import { useNetworkTraffic } from '@/queries/useNetworkTraffic';
import { useVatsimMetarQuery } from '@/queries/useVatsimMetarQuery';
import { useVatsimQuery } from '@/queries/useVatsimQuery';
import { type NavLayerSwitch, useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { FeatureDebugInfo, useMapStore } from '@/stores/mapStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { planePositionFrom, usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStandHoverStore } from '@/stores/standHoverStore';
import type { ParsedAirport } from '@/types/apt';
import type { EnrichedFlightPlan } from '@/types/fms';
import { Coordinates } from '@/types/geo';
import { LayerVisibility, NavLayerVisibility } from '@/types/layers';
import { PLANE_STATE_INTERVAL_MS, type PlaneState } from '@/types/xplane';
import { MapDialogs } from './MapDialogs';
import {
  applyAirportTheme,
  applyNavVisibilityChange,
  useAirfieldLights,
  useAirfieldStrobes,
  useAirportFilters,
  useAirportInteractions,
  useAirportRenderer,
  useApproachLightAnimation,
  useBasemapLabelLanguage,
  useCityLights,
  useCursorElevation,
  useFlightReplay,
  useFlightTrail,
  useGateSearchHighlight,
  useGroundWeather,
  // useIdleOrbit, // disabled for GPU perf (#59)
  useMapContextMenu,
  useMapSetup,
  useMeasureTool,
  useNatTracksSync,
  useNavLayerSync,
  useNetworkAtcSync,
  useNetworkRouteSync,
  useNetworkTrafficSync,
  usePinDrop,
  useProcedureRouteSync,
  useRangeRingsSync,
  useRasterReferenceLabels,
  useRouteLineSync,
  useSolarClock,
  useSolarSky,
  useTaxiRouteSync,
  useTerrainShading,
  useTrackControl,
  useVatsimSectorSync,
} from './hooks';
import { useChartOverlaySync } from './hooks/useChartOverlaySync';
import { useMapPadding } from './hooks/useMapPadding';
import { useMapPanelLayout } from './hooks/useMapPanelLayout';
import { useProfileControl } from './hooks/useProfileControl';
import { useProfileHoverSync } from './hooks/useProfileHoverSync';
import { useSatelliteClouds } from './hooks/useSatelliteClouds';
import { useSimTraffic } from './hooks/useSimTraffic';
import { useWeatherRadar } from './hooks/useWeatherRadar';
import {
  addFlightPlanLayer,
  applyNetworkAtcTheme,
  bringNetworkAtcLayersToTop,
  bringNetworkRouteLayersToTop,
  bringNetworkTrafficLayersToTop,
  bringPlaneLayerToTop,
  bringVatsimSectorLayersToTop,
  firLayer,
  fitMapToFlightPlan,
  removeFlightPlanLayer,
  removePlaneLayer,
  updatePlaneLayer,
} from './layers';
import { applyNavLayerTheme } from './layers/navigation/navTheme';
import './map-animations.css';
import { makePreserveCustomStyle } from './utils/globeUtils';
import ChartOverlayCard from './widgets/ChartOverlayCard';
import CompassWidget from './widgets/CompassWidget';
import DevDebugOverlay from './widgets/DevDebugOverlay';
import FlightStrip from './widgets/FlightStrip';
import LandingReportCard from './widgets/LandingReportCard';
import MapContextMenu from './widgets/MapContextMenu';
import MeasureLabel from './widgets/MeasureLabel';
import NavInfoPopup from './widgets/NavInfoPopup';
import NetworkPopup from './widgets/NetworkPopup';
import ReplayWidget from './widgets/ReplayWidget';
import StandHoverCard from './widgets/StandHoverCard';

interface MapProps {
  airports: Airport[];
}

/** Network overlays sit above airport geometry: sectors, then ATC badges, the selected route, the pilots. */
function bringNetworkOverlaysToTop(map: maplibregl.Map): void {
  bringVatsimSectorLayersToTop(map);
  bringNetworkAtcLayersToTop(map);
  bringNetworkRouteLayersToTop(map);
  bringNetworkTrafficLayersToTop(map, 'vatsim');
  bringNetworkTrafficLayersToTop(map, 'ivao');
}

const CLICKABLE_LAYERS = [
  'airport-linear-features',
  'airport-linear-features-border',
  'airport-linear-features-centerline',
  'airport-linear-features-centerline-border',
  'airport-gates',
  'airport-runways',
  'airport-windsocks',
];

export default function Map({ airports }: MapProps) {
  useUsageTracking();
  const selectedICAO = useAppStore((s) => s.selectedICAO);
  const selectedAirportData = useAppStore((s) => s.selectedAirportData);
  const showSidebar = useAppStore((s) => s.showSidebar);
  const storeSelectAirport = useAppStore((s) => s.selectAirport);
  const pendingAirportSelectionIcao = useAppStore((s) => s.pendingAirportSelectionIcao);
  const clearPendingAirportSelection = useAppStore((s) => s.clearPendingAirportSelection);
  const pendingStartRunway = useAppStore((s) => s.pendingStartRunway);
  const clearPendingStartRunway = useAppStore((s) => s.clearPendingStartRunway);
  const pendingStartGate = useAppStore((s) => s.pendingStartGate);
  const clearPendingStartGate = useAppStore((s) => s.clearPendingStartGate);

  const layerVisibility = useMapStore((s) => s.layerVisibility);
  const navVisibility = useMapStore((s) => s.navVisibility);
  const isNightMode = useMapStore((s) => s.isNightMode);
  const debugEnabled = useMapStore((s) => s.debugEnabled);
  const vatsimEnabled = useMapStore((s) => s.vatsimEnabled);
  const ivaoEnabled = useMapStore((s) => s.ivaoEnabled);
  const weatherRadarEnabled = useMapStore((s) => s.weatherRadarEnabled);
  const setWeatherRadarEnabled = useMapStore((s) => s.setWeatherRadarEnabled);
  const cloudLayerEnabled = useMapStore((s) => s.cloudLayerEnabled);
  const terrainShadingEnabled = useMapStore((s) => s.terrainShadingEnabled);
  const flightTrailEnabled = useMapStore((s) => s.flightTrailEnabled);
  const showPlaneTracker = useMapStore((s) => s.showPlaneTracker);
  const followPlane = useMapStore((s) => s.followPlane);
  const setFollowPlane = useMapStore((s) => s.setFollowPlane);
  const toggleNavLayer = useMapStore((s) => s.toggleNavLayer);
  const setSelectedFeature = useMapStore((s) => s.setSelectedFeature);
  const setVatsimEnabled = useMapStore((s) => s.setVatsimEnabled);
  const setIvaoEnabled = useMapStore((s) => s.setIvaoEnabled);
  const setShowPlaneTracker = useMapStore((s) => s.setShowPlaneTracker);

  const mapStyleUrl = useSettingsStore((s) => s.map.mapStyleUrl);
  const dynamicSkyEnabled = useSettingsStore((s) => s.graphics.dynamicSky);
  const cityLightsEnabled = useSettingsStore((s) => s.graphics.cityLights);
  const landingReportEnabled = useSettingsStore((s) => s.flights.landingReport);
  const landingFlyTo = useSettingsStore((s) => s.flights.landingFlyTo);
  const fmsData = useFlightPlanStore((s) => s.fmsData);

  // Refs for stable airport click callback (avoids circular dependency)
  const renderAirportRef = useRef<
    ((icao: string, center: [number, number]) => Promise<ParsedAirport | null>) | null
  >(null);
  const startAnimationsRef = useRef<(() => void) | null>(null);
  const stopAnimationsRef = useRef<(() => void) | null>(null);
  const applyLayerVisibilityRef = useRef<((visibility: LayerVisibility) => void) | null>(null);
  const layerVisibilityRef = useRef<LayerVisibility>(layerVisibility);
  const bringNetworkLayersToTopRef = useRef<(() => void) | null>(null);
  const selectedICAORef = useRef<string | null>(null);
  const airportsRef = useRef<Airport[]>(airports);
  useEffect(() => {
    airportsRef.current = airports;
  });

  // Stable callback for airport click - uses refs to access renderer functions
  const handleAirportClick = useCallback(async (icao: string, coords: [number, number]) => {
    try {
      useMapStore.getState().setSelectedFeature(null);
      const parsedAirport = await renderAirportRef.current?.(icao, coords);
      if (parsedAirport) {
        const airportEntry = airportsRef.current.find((a) => a.icao === icao);
        useAppStore.getState().selectAirport(icao, parsedAirport, airportEntry?.isCustom);
        setTimeout(() => {
          startAnimationsRef.current?.();
          applyLayerVisibilityRef.current?.(layerVisibilityRef.current);
          // Bring network layers to top after airport rendering
          bringNetworkLayersToTopRef.current?.();
        }, 100);
      } else {
        useAppStore.getState().clearAirport();
        stopAnimationsRef.current?.();
      }
    } catch (err) {
      window.appAPI.log.error('Airport click error', err);
    }
  }, []);

  // Map initialization
  const mapRootRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const plannerOpen = usePlanBuilderStore((s) => s.isOpen);
  const hasAirportPanel = showSidebar && selectedAirportData !== null;
  const { singlePanel, inlineExplore, activePanel, setActivePanel } = useMapPanelLayout(
    mapRootRef,
    toolbarRef,
    hasAirportPanel
  );
  const sharePanelSpace = singlePanel && plannerOpen && hasAirportPanel;
  const activatePlanner = useCallback(() => setActivePanel('planner'), [setActivePanel]);
  const activateAirport = useCallback(() => setActivePanel('airport'), [setActivePanel]);
  const { mapRef, mapContainerRef } = useMapSetup({
    airports,
    mapStyleUrl,
    onAirportClick: handleAirportClick,
    flightPlan: fmsData,
  });

  // Airport renderer
  const {
    renderAirport,
    setLayerVisibility: applyLayerVisibility,
    startAnimations,
    stopAnimations,
  } = useAirportRenderer(mapRef, isNightMode);

  // Update refs after useAirportRenderer is called
  useEffect(() => {
    renderAirportRef.current = renderAirport;
    startAnimationsRef.current = startAnimations;
    stopAnimationsRef.current = stopAnimations;
    applyLayerVisibilityRef.current = applyLayerVisibility;
    bringNetworkLayersToTopRef.current = () => {
      if (mapRef.current) bringNetworkOverlaysToTop(mapRef.current);
    };
  }, [renderAirport, startAnimations, stopAnimations, applyLayerVisibility, mapRef]);

  useEffect(() => {
    layerVisibilityRef.current = layerVisibility;
    // Push the change straight to the map. Without this, visibility was only
    // applied inside selectAirport, so toggling a layer did nothing until the
    // airport was re-selected. Nothing toggled these at runtime before, so the
    // gap was invisible.
    applyLayerVisibility(layerVisibility);
  }, [layerVisibility, applyLayerVisibility]);

  useEffect(() => {
    selectedICAORef.current = selectedICAO;
  }, [selectedICAO]);

  // Airport interactions (gates, runway ends, helipads). Stand hover updates
  // per mousemove, so it goes through its own store — only StandHoverCard
  // re-renders, not this component.
  const setStandHover = useStandHoverStore((s) => s.setHover);
  const { selectGateAsStart, selectRunwayEndAsStart, selectHelipadAsStart, navigateToRunway } =
    useAirportInteractions({
      mapRef,
      selectedAirportData,
      onStandHover: setStandHover,
    });

  // Queries - VATSIM METAR always fetched for selected airport (independent of live traffic toggle)
  useVatsimMetarQuery(selectedICAO);

  // Get airport coordinates - prefer airports array, fallback to metadata
  const selectedAirport = useMemo(
    () => airports.find((a) => a.icao === selectedICAO),
    [airports, selectedICAO]
  );
  const navDataLocation: Coordinates | null = useMemo(() => {
    // First try the airports array (always has coords)
    if (selectedAirport) {
      return { latitude: selectedAirport.lat, longitude: selectedAirport.lon };
    }
    // Fallback to metadata
    if (selectedAirportData?.metadata?.datum_lat && selectedAirportData?.metadata?.datum_lon) {
      return {
        latitude: parseFloat(selectedAirportData.metadata.datum_lat),
        longitude: parseFloat(selectedAirportData.metadata.datum_lon),
      };
    }
    return null;
  }, [selectedAirport, selectedAirportData]);
  const { data: navData } = useNavDataQuery(
    navDataLocation?.latitude ?? null,
    navDataLocation?.longitude ?? null,
    50
  );

  const { data: vatsimData } = useVatsimQuery(vatsimEnabled);
  const { data: vatsimSectorResult } = useVatsimSectorQuery(vatsimEnabled);

  // The two networks never show together; the store switches one off when the other goes on.
  const {
    network: activeNetwork,
    pilots: networkPilots,
    stations: networkStations,
  } = useNetworkTraffic();
  const basemapTheme = useMemo(() => getBasemapTheme(mapStyleUrl), [mapStyleUrl]);

  // Plane tracker - live position via WebSocket. Snapshots go to planeStore;
  // this component only subscribes to the connection flag so a position
  // update does not re-render the whole map UI.
  usePlaneStateStream();
  useFlightRecorderStream();
  const isXPlaneConnected = usePlaneStore((s) => s.connected);

  // Auto-enable plane tracker ONCE when X-Plane WebSocket first connects. Reported as
  // xplane_connected, not as the user switching the tracker on.
  const hasAutoEnabledRef = useRef(false);
  useEffect(() => {
    if (!isXPlaneConnected || hasAutoEnabledRef.current) return;
    hasAutoEnabledRef.current = true;
    trackEvent('xplane_connected', {});
    if (!window.appAPI.isRemoteClient) window.appAPI.requestAttention();
    if (!showPlaneTracker) setShowPlaneTracker(true);
  }, [isXPlaneConnected, showPlaneTracker, setShowPlaneTracker]);

  // Plane layer sync - push each snapshot straight to the map layer
  const ownshipSize = useSettingsStore((s) => s.graphics.ownshipSize);
  const ownshipColor = useSettingsStore((s) => s.graphics.ownshipColor);
  const ownshipAltitudeCues = useSettingsStore((s) => s.graphics.ownshipAltitudeCues);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!showPlaneTracker || !isXPlaneConnected) {
      removePlaneLayer(map);
      return;
    }

    const style = { size: ownshipSize, color: ownshipColor, altitudeCues: ownshipAltitudeCues };
    // Behind X-Plane the window is hidden: every snapshot would still have the
    // map's workers rebuild the aircraft's data for a map nobody sees.
    const apply = (state: PlaneState | null) => {
      if (document.hidden) return;
      const position = planePositionFrom(state);
      if (!position) return;
      updatePlaneLayer(map, position, style);
      bringPlaneLayerToTop(map);
    };
    const onVisible = () => apply(usePlaneStore.getState().state);
    apply(usePlaneStore.getState().state);
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = usePlaneStore.subscribe((s, prev) => {
      if (s.state !== prev.state) apply(s.state);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [mapRef, showPlaneTracker, isXPlaneConnected, ownshipSize, ownshipColor, ownshipAltitudeCues]);

  // Cleanup plane layer on unmount
  useEffect(() => {
    const map = mapRef.current;
    return () => {
      if (map) {
        removePlaneLayer(map);
      }
    };
  }, [mapRef]);

  // Nav layer sync
  useNavLayerSync({
    mapRef,
    navData,
    navVisibility,
    theme: basemapTheme,
  });

  useGateSearchHighlight(mapRef);

  // Online network traffic, and the selected pilot's route
  useNetworkTrafficSync({ mapRef, network: activeNetwork, pilots: networkPilots });
  useNetworkRouteSync({ mapRef, airports, pilots: networkPilots });

  useVatsimSectorSync({
    mapRef,
    sectorResult: vatsimSectorResult,
    vatsimData,
    vatsimEnabled,
  });

  useNetworkAtcSync({ mapRef, airports, stations: networkStations, theme: basemapTheme });

  // Nav and airport layers added later would cover the network marks; every style change
  // re-asserts the order. The move is a no-op once they are on top, so this settles at once.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeNetwork) return;
    const keepOnTop = () => bringNetworkOverlaysToTop(map);
    map.on('styledata', keepOnTop);
    return () => {
      map.off('styledata', keepOnTop);
    };
  }, [mapRef, activeNetwork]);

  // Preview line for the planner's Explore flyout
  useRouteLineSync({
    mapRef,
    airports,
  });

  // Procedure route sync - renders selected procedure on map
  useProcedureRouteSync({ mapRef });

  // North Atlantic tracks offered to the planner, pickable on the map
  useNatTracksSync({ mapRef });

  // The FAA approach chart the pilot laid over the map
  useChartOverlaySync({ mapRef, theme: basemapTheme });

  // Range rings sync - renders reach circles from selected airport
  useRangeRingsSync({ mapRef, navDataLocation });

  // Taxi route sync — renders user-placed waypoints as native MapLibre layers.
  // Visual layers (casing/line/chevrons) slot between airport centerlines and
  // markings; interactive helpers (preview/endpoints/handle) sit on top.
  useTaxiRouteSync(mapRef);

  // Approach light "rabbit" animation — canvas overlay, no MapLibre repaints
  useApproachLightAnimation(mapRef);
  useGroundWeather(mapRef);
  useSimTraffic(mapRef);
  useAirfieldLights(mapRef);
  useAirfieldStrobes(mapRef);

  // Pin-drop custom start location
  const { placeAtCenter: handlePinDrop, placeAtCoordinates: handlePinDropAtCoordinates } =
    usePinDrop({ mapRef });
  const handleStartHere = useCallback(
    (lat: number, lon: number) => {
      void handlePinDropAtCoordinates(lat, lon, { fly: false });
    },
    [handlePinDropAtCoordinates]
  );

  // Weather radar overlay
  const weatherRadarControls = useWeatherRadar(mapRef, weatherRadarEnabled);
  useSatelliteClouds(mapRef, cloudLayerEnabled);

  // Sun-driven scene: one clock feeds the sky lighting and the city lights.
  // Each hook subscribes to the solar store directly, so a tick never
  // re-renders this component.
  useSolarClock();
  useSolarSky(mapRef, dynamicSkyEnabled);
  useCityLights(mapRef, cityLightsEnabled);

  // Terrain shading (hillshade + contour lines)
  // Imagery basemaps show their own relief; shading would only darken the photo.
  useTerrainShading(mapRef, terrainShadingEnabled && terrainShadingAllowed(mapStyleUrl));

  // Recorded track behind the aircraft, touchdown markers and flight replay.
  useFlightTrail({
    mapRef,
    enabled: flightTrailEnabled,
    flyToLanding: landingReportEnabled && landingFlyTo,
  });
  useFlightReplay(mapRef);

  const handleShowLanding = useCallback(
    (lat: number, lon: number) => {
      mapRef.current?.flyTo({ center: [lon, lat], zoom: 15, pitch: 0, duration: 2000 });
    },
    [mapRef]
  );

  // Cursor-following terrain elevation, published to the map store for the
  // compass widget.
  useCursorElevation(mapRef);
  useMapContextMenu(mapRef);
  useBasemapLabelLanguage(mapRef);
  useRasterReferenceLabels(mapRef, mapStyleUrl);
  useMeasureTool(mapRef);

  // Airport dot filters (type, surface, IATA, custom, runways)
  useAirportFilters(mapRef);

  // Idle orbit disabled — continuous easeTo causes 50%+ GPU usage (#59)
  // useIdleOrbit({ mapRef, airportCenter: navDataLocation });

  // Flight plan state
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
  useMapPadding({
    mapRef,
    rootRef: mapRootRef,
    onChange: () => {
      const map = mapRef.current;
      const plan = useFlightPlanStore.getState().fmsData;
      if (!map || !plan || !planFitUntouchedRef.current) return false;
      fitPlan(map, plan);
      return true;
    },
  });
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

  // Handle waypoint click from FlightPlanBar
  const handleWaypointClick = useCallback(
    (chip: import('@/types/fms').FlightPlanChip) => {
      // Clicking a departure or arrival chip jumps to that airport's layout
      // and re-uses the same channel as deep links / SimBrief. The watcher
      // effect above does the flyTo, so skip the manual flyTo for these.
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

  // Load FIR boundaries on map load
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !NAV_GLOBAL_LOADING.firBoundaries) return;

    const loadFIR = async () => {
      if (!map.isStyleLoaded()) {
        map.once('style.load', loadFIR);
        return;
      }

      try {
        const allAirspaces = await window.navAPI.getAllAirspaces();
        if (allAirspaces.length > 0) {
          await firLayer.add(map, allAirspaces);
          firLayer.setVisibility(map, useMapStore.getState().navVisibility.airspaces);
        }
      } catch (err) {
        window.appAPI.log.error('Failed to load airspaces', err);
      }
    };

    loadFIR();
  }, [mapRef]);

  // Style change handler — uses transformStyle to carry over all custom
  // sources/layers into the new basemap, avoiding the nuke-and-re-add cascade.
  const previousStyleUrlRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Skip if this is the initial render or style URL hasn't changed
    if (previousStyleUrlRef.current === null) {
      previousStyleUrlRef.current = mapStyleUrl;
      return;
    }

    if (previousStyleUrlRef.current === mapStyleUrl) {
      return;
    }

    previousStyleUrlRef.current = mapStyleUrl;

    map.setStyle(resolveMapStyleArg(mapStyleUrl), {
      transformStyle: makePreserveCustomStyle(map),
    });

    // Re-apply airport overlay colors for the new basemap theme. `style.load`
    // fires once after setStyle finishes restoring sources/layers via
    // transformStyle — at that point the airport layers exist again and
    // setPaintProperty is safe.
    map.once('style.load', () => {
      applyAirportTheme(map, getBasemapTheme(mapStyleUrl));
      applyNetworkAtcTheme(map, getBasemapTheme(mapStyleUrl));
      applyNavLayerTheme(map, getBasemapTheme(mapStyleUrl));
    });
  }, [mapStyleUrl, mapRef]);

  // Debug mode click handler
  const handleFeatureClick = useCallback(
    (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      const feature = e.features?.[0];
      if (!debugEnabled || !feature) return;

      const props = feature.properties || {};
      const geom = feature.geometry;
      const layerId = feature.layer?.id || 'unknown';

      let featureType: FeatureDebugInfo['type'] = 'unknown';
      if (layerId.includes('linear-feature')) featureType = 'line';
      else if (layerId.includes('sign')) featureType = 'sign';
      else if (layerId.includes('gate')) featureType = 'gate';
      else if (layerId.includes('runway')) featureType = 'runway';
      else if (layerId.includes('taxiway')) featureType = 'taxiway';

      const debugInfo: FeatureDebugInfo = {
        type: featureType,
        name: (props.name as string) || (props.text as string) || undefined,
        properties: { ...props, _layerId: layerId },
        coordinates:
          geom.type === 'Point'
            ? ((geom as GeoJSON.Point).coordinates as [number, number])
            : geom.type === 'LineString'
              ? ((geom as GeoJSON.LineString).coordinates as [number, number][])
              : undefined,
      };

      setSelectedFeature(debugInfo);
    },
    [debugEnabled, setSelectedFeature]
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Store handlers for cleanup (use globalThis.Map to avoid conflict with component name)
    const mouseEnterHandlers = new globalThis.Map<string, () => void>();
    const mouseLeaveHandlers = new globalThis.Map<string, () => void>();

    if (debugEnabled) {
      CLICKABLE_LAYERS.forEach((layerId) => {
        const enterHandler = () => {
          map.getCanvas().style.cursor = 'crosshair';
        };
        const leaveHandler = () => {
          map.getCanvas().style.cursor = '';
        };

        mouseEnterHandlers.set(layerId, enterHandler);
        mouseLeaveHandlers.set(layerId, leaveHandler);

        map.on('click', layerId, handleFeatureClick);
        map.on('mouseenter', layerId, enterHandler);
        map.on('mouseleave', layerId, leaveHandler);
      });
    }

    return () => {
      CLICKABLE_LAYERS.forEach((layerId) => {
        map.off('click', layerId, handleFeatureClick);

        const enterHandler = mouseEnterHandlers.get(layerId);
        const leaveHandler = mouseLeaveHandlers.get(layerId);
        if (enterHandler) map.off('mouseenter', layerId, enterHandler);
        if (leaveHandler) map.off('mouseleave', layerId, leaveHandler);
      });
    };
  }, [mapRef, debugEnabled, handleFeatureClick]);

  // Frame an airport using the runway-endpoint bounding box rather than a
  // fixed-zoom flyTo. Big airports zoom out enough to show the whole layout;
  // tiny strips stay close (capped by maxZoom). For heliports/no-runway
  // airports the bounds are degenerate, so fall back to a flyTo with a
  // sensible zoom. Used on select and when the panel asks to recenter.
  const frameAirport = useCallback(
    (parsedAirport: ParsedAirport, center: [number, number]) => {
      if (mapRef.current) {
        const map = mapRef.current;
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
          map.fitBounds(bounds, { padding: 80, duration: 1500, maxZoom: 15 });
        } else {
          map.flyTo({ center, zoom: 14, duration: 1500 });
        }
      }
    },
    [mapRef]
  );

  const selectAirport = useCallback(
    async (airport: Airport) => {
      setSelectedFeature(null);
      const parsedAirport = await renderAirport(airport.icao, [airport.lon, airport.lat]);
      if (parsedAirport) {
        storeSelectAirport(airport.icao, parsedAirport);
        frameAirport(parsedAirport, [airport.lon, airport.lat]);
        setTimeout(() => {
          startAnimations();
          applyLayerVisibility(layerVisibility);
          // Bring network layers to top after airport rendering
          if (mapRef.current) bringNetworkOverlaysToTop(mapRef.current);
        }, 100);
      }
    },
    [
      mapRef,
      renderAirport,
      frameAirport,
      startAnimations,
      applyLayerVisibility,
      layerVisibility,
      storeSelectAirport,
      setSelectedFeature,
    ]
  );

  // The airport panel asked to bring the selected airport back into view: camera
  // only, so the start position and the rendered layers stay as they are.
  const pendingFrameAirport = useAppStore((s) => s.pendingFrameAirport);
  const clearPendingFrameAirport = useAppStore((s) => s.clearPendingFrameAirport);
  useEffect(() => {
    if (!pendingFrameAirport) return;
    clearPendingFrameAirport();
    if (!selectedICAO || !selectedAirportData) return;
    const airport = airports.find((a) => a.icao === selectedICAO);
    if (airport) frameAirport(selectedAirportData, [airport.lon, airport.lat]);
  }, [
    pendingFrameAirport,
    clearPendingFrameAirport,
    selectedICAO,
    selectedAirportData,
    airports,
    frameAirport,
  ]);

  // In-app jump-to-airport channel — flight-plan chips, SimBrief panel, etc.
  // dispatch via appStore.requestSelectAirport(icao); we resolve and clear.
  // selectAirport() handles the camera (fitBounds on runway extent), so no
  // flyTo here.
  useEffect(() => {
    if (!pendingAirportSelectionIcao) return;
    const airport = airports.find((a) => a.icao === pendingAirportSelectionIcao);
    if (airport) {
      selectAirport(airport);
    }
    // Clear regardless — if the ICAO isn't in our list there's nothing to do
    // and a stale pending value shouldn't hang around.
    clearPendingAirportSelection();
  }, [pendingAirportSelectionIcao, airports, selectAirport, clearPendingAirportSelection]);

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

  const handleNavLayerToggle = useCallback(
    (layer: keyof NavLayerVisibility) => {
      toggleNavLayer(layer);
      const newVisibility = { ...navVisibility, [layer]: !navVisibility[layer] };

      const map = mapRef.current;
      if (map) {
        applyNavVisibilityChange(map, layer, newVisibility);
        if (layer === 'airspaces') {
          firLayer.setVisibility(map, newVisibility.airspaces);
        }
      }
    },
    [mapRef, toggleNavLayer, navVisibility]
  );

  // An assistant asked for something only the map can do. Each branch calls what a click
  // calls, so the result is the one the pilot would get.
  const pendingMapCommand = useAppStore((s) => s.pendingMapCommand);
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
        void handlePinDropAtCoordinates(command.latitude, command.longitude, {
          heading: command.heading,
        });
        return;
      case 'navLayers':
        for (const layer of Object.keys(command.layers) as NavLayerSwitch[]) {
          if (command.layers[layer] !== navVisibility[layer]) handleNavLayerToggle(layer);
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
    handlePinDropAtCoordinates,
    navVisibility,
    handleNavLayerToggle,
    fitPlan,
  ]);

  const handleToggleWeatherRadar = useCallback(() => {
    setWeatherRadarEnabled(!weatherRadarEnabled);
  }, [weatherRadarEnabled, setWeatherRadarEnabled]);

  // The sync hooks take each network's layers off the map when its flag drops.
  const handleToggleVatsim = useCallback(() => {
    setVatsimEnabled(!vatsimEnabled);
  }, [vatsimEnabled, setVatsimEnabled]);

  const handleToggleIvao = useCallback(() => {
    setIvaoEnabled(!ivaoEnabled);
  }, [ivaoEnabled, setIvaoEnabled]);

  const handleTogglePlaneTracker = useCallback(() => {
    if (showPlaneTracker) {
      setShowPlaneTracker(false);
      if (mapRef.current) removePlaneLayer(mapRef.current);
      trackEvent('layer_disabled', { layer: 'plane_tracker' });
    } else {
      setShowPlaneTracker(true);
      trackEvent('layer_enabled', { layer: 'plane_tracker' });
    }
  }, [mapRef, showPlaneTracker, setShowPlaneTracker]);

  // Track button (bottom-left map control)
  useTrackControl({ mapRef, onToggle: handleTogglePlaneTracker, isConnected: isXPlaneConnected });
  // Vertical profile show/hide button, next to it
  useProfileControl(mapRef);
  // The ball on the map that follows the cursor on the vertical profile
  useProfileHoverSync(mapRef);
  // Start fetching terrain under the plan as soon as there is one, so the profile opens ready
  useRouteTerrain();

  // Track programmatic map movements to avoid disabling follow mode
  const isProgrammaticMoveRef = useRef(false);

  const handleCenterPlane = useCallback(() => {
    const planePosition = planePositionFrom(usePlaneStore.getState().state);
    if (!planePosition || !mapRef.current) return;
    // Toggle follow mode
    const newFollowState = !followPlane;
    setFollowPlane(newFollowState);
    // Reported here, not from map state: a map drag also switches follow mode off.
    trackEvent(newFollowState ? 'layer_enabled' : 'layer_disabled', { layer: 'follow_plane' });

    if (newFollowState) {
      // Mark as programmatic to avoid triggering disable
      isProgrammaticMoveRef.current = true;
      mapRef.current.flyTo({
        center: [planePosition.lng, planePosition.lat],
        bearing: planePosition.heading ?? 0,
        zoom: 12,
        duration: 1500,
      });
      // Reset after animation completes
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 1600);
    }
  }, [mapRef, followPlane, setFollowPlane]);

  // Follow plane position and heading when follow mode is active. Position
  // snapshots arrive at a fixed rate from the main process; a linear ease
  // of the same length glides the camera between them instead of stepping.
  // A parked aircraft produces identical snapshots, which must not keep the
  // map animating.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followPlane) return;

    let last: { lng: number; lat: number; heading: number } | null = null;
    const follow = (state: PlaneState | null) => {
      // Hidden behind X-Plane, each move would still load tiles for a map nobody sees.
      if (document.hidden) return;
      const position = planePositionFrom(state);
      if (!position) return;
      const target = { lng: position.lng, lat: position.lat, heading: position.heading ?? 0 };
      if (
        last &&
        last.lng === target.lng &&
        last.lat === target.lat &&
        last.heading === target.heading
      ) {
        return;
      }
      last = target;

      isProgrammaticMoveRef.current = true;
      map.easeTo({
        center: [target.lng, target.lat],
        bearing: target.heading,
        duration: PLANE_STATE_INTERVAL_MS,
        easing: (t) => t,
      });
      isProgrammaticMoveRef.current = false;
    };
    follow(usePlaneStore.getState().state);
    const onVisible = () => follow(usePlaneStore.getState().state);
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = usePlaneStore.subscribe((s, prev) => {
      if (s.state !== prev.state) follow(s.state);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [mapRef, followPlane]);

  // Disable follow mode when user interacts with the map (not programmatic)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const disableFollow = () => {
      // Only disable if this is a user interaction, not programmatic
      if (!isProgrammaticMoveRef.current && followPlane) {
        setFollowPlane(false);
      }
    };

    // User interactions that should disable follow mode
    map.on('dragstart', disableFollow);

    return () => {
      map.off('dragstart', disableFollow);
    };
  }, [mapRef, followPlane, setFollowPlane]);

  return (
    <div ref={mapRootRef} className="relative h-full w-full overflow-hidden">
      {/* MapLibre container - fills entire viewport */}
      <div className="absolute inset-0">
        <div ref={mapContainerRef} className="h-full w-full" />
      </div>

      {/* Top bar overlay - full width, above the sidebar and the planner so search results stay visible */}
      <div ref={toolbarRef} data-map-dock="top" className="absolute inset-x-0 top-0 z-40">
        <Toolbar
          airports={airports}
          onSelectAirport={selectAirport}
          onToggleVatsim={handleToggleVatsim}
          onToggleIvao={handleToggleIvao}
          onToggleWeatherRadar={handleToggleWeatherRadar}
          weatherRadarControls={weatherRadarControls}
          onNavToggle={handleNavLayerToggle}
          onPinDrop={handlePinDrop}
          onPinDropAtCoordinates={handlePinDropAtCoordinates}
          onActivatePlanner={activatePlanner}
        />
        <div className="px-4 pt-2 empty:hidden">
          <FlightPlanBar onWaypointClick={handleWaypointClick} />
        </div>
      </div>

      {/* Map widgets - left side */}
      <CompassWidget />
      <DevDebugOverlay mapRef={mapRef} />

      {showPlaneTracker && <FlightStrip onCenterPlane={handleCenterPlane} />}

      {/* Vertical profile of the loaded plan: along the bottom edge by default, draggable */}
      <ProfileStrip airports={airports} />

      {/* Replay transport above the flight strip (and above the profile strip when it is open); the
          landing card floats bottom-right and is draggable */}
      <div className="absolute bottom-[var(--map-replay-bottom,6rem)] left-1/2 z-20 -translate-x-1/2">
        <ReplayWidget />
      </div>
      {landingReportEnabled && <LandingReportCard onShowOnMap={handleShowLanding} />}
      <StandHoverCard />
      <ChartOverlayCard />
      <NavInfoPopup mapRef={mapRef} airports={airports} />
      {activeNetwork && <NetworkPopup mapRef={mapRef} airports={airports} pilots={networkPilots} />}
      <MapContextMenu mapRef={mapRef} onStartHere={handleStartHere} />
      <MeasureLabel mapRef={mapRef} />

      {/* Flight Info Panel - shows SimBrief data when loaded */}
      <FlightInfoPanel />

      {/* Flight planner - docked left, the map is its live preview */}
      <SectionErrorBoundary name="FlightPlanBuilder">
        <FlightPlanBuilder
          airports={airports}
          foldForSpace={sharePanelSpace && activePanel === 'airport'}
          inlineExplore={inlineExplore}
          onActivate={activatePlanner}
        />
      </SectionErrorBoundary>

      {/* Airport Info Panel - floating overlay */}
      {hasAirportPanel && (
        <SectionErrorBoundary name="AirportInfoPanel">
          <AirportInfoPanel
            onSelectRunway={navigateToRunway}
            onSelectGateAsStart={selectGateAsStart}
            onSelectRunwayEndAsStart={selectRunwayEndAsStart}
            onSelectHelipadAsStart={selectHelipadAsStart}
            foldForSpace={sharePanelSpace && activePanel === 'planner'}
            onActivate={activateAirport}
          />
        </SectionErrorBoundary>
      )}

      {/* Dialogs read their own open state so toggling one never re-renders the map tree */}
      <MapDialogs />
    </div>
  );
}
