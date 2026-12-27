import { Suspense, lazy, useCallback, useEffect, useMemo, useRef } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import FlightPlanBuilder from '@/components/dialogs/FlightPlanBuilder';
import AirportInfoPanel from '@/components/layout/AirportInfoPanel';
import FlightInfoPanel from '@/components/layout/FlightInfoPanel';
import FlightPlanBar from '@/components/layout/FlightPlanBar';
import ProfileStrip from '@/components/layout/ProfileStrip';
import Toolbar from '@/components/layout/Toolbar';
import { useRouteTerrain } from '@/hooks/useRouteProfile';
import { getBasemapTheme } from '@/lib/map/basemapTheme';
import { terrainShadingAllowed } from '@/lib/map/terrainShading';
import { Airport } from '@/lib/xplaneServices/dataService';
import { useUsageTracking, useVatsimSectorQuery } from '@/queries';
import { useSelectedAirportNavData } from '@/queries/useNavDataQuery';
import { useNetworkTraffic } from '@/queries/useNetworkTraffic';
import { useVatsimMetarQuery } from '@/queries/useVatsimMetarQuery';
import { useVatsimQuery } from '@/queries/useVatsimQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { useMapStore } from '@/stores/mapStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStandHoverStore } from '@/stores/standHoverStore';
import { MapDialogs } from './MapDialogs';
import {
  useAirfieldLights,
  useAirfieldStrobes,
  useAirportFilters,
  useAirportInteractions,
  useAirportSelection,
  useApproachLightAnimation,
  useAssistantMapRequests,
  useBasemapLabelLanguage,
  useBasemapStyleSwitch,
  useCityLights,
  useCursorElevation,
  useDebugFeatureClick,
  useFirBoundaries,
  useFlightPlanCamera,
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
  useNavLayerToggle,
  useNetworkAtcSync,
  useNetworkRouteSync,
  useNetworkTrafficSync,
  usePinDrop,
  usePlaneTracker,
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
import { useSceneryCoverageSync } from './hooks/useSceneryCoverageSync';
import { useSimTraffic } from './hooks/useSimTraffic';
import { useWeatherRadar } from './hooks/useWeatherRadar';
import { bringNetworkOverlaysToTop } from './layers';
import './map-animations.css';
import ChartOverlayCard from './widgets/ChartOverlayCard';
import CompassWidget from './widgets/CompassWidget';
import FlightStrip from './widgets/FlightStrip';
import LandingReportCard from './widgets/LandingReportCard';
import MapContextMenu from './widgets/MapContextMenu';
import MeasureLabel from './widgets/MeasureLabel';
import NavInfoPopup from './widgets/NavInfoPopup';
import NetworkPopup from './widgets/NetworkPopup';
import ReplayWidget from './widgets/ReplayWidget';
import SceneryCoverageCard from './widgets/SceneryCoverageCard';
import StandHoverCard from './widgets/StandHoverCard';

interface MapProps {
  airports: Airport[];
}

// The developer overlay draws nothing until it is called up, and brings the 3D engine with it.
const DevDebugOverlay = lazy(() => import('./widgets/DevDebugOverlay'));

export default function Map({ airports }: MapProps) {
  useUsageTracking();
  const selectedICAO = useAppStore((s) => s.selectedICAO);
  const selectedAirportData = useAppStore((s) => s.selectedAirportData);
  const showSidebar = useAppStore((s) => s.showSidebar);

  const layerVisibility = useMapStore((s) => s.layerVisibility);
  const navVisibility = useMapStore((s) => s.navVisibility);
  const vatsimEnabled = useMapStore((s) => s.vatsimEnabled);
  const ivaoEnabled = useMapStore((s) => s.ivaoEnabled);
  const weatherRadarEnabled = useMapStore((s) => s.weatherRadarEnabled);
  const setWeatherRadarEnabled = useMapStore((s) => s.setWeatherRadarEnabled);
  const cloudLayerEnabled = useMapStore((s) => s.cloudLayerEnabled);
  const terrainShadingEnabled = useMapStore((s) => s.terrainShadingEnabled);
  const flightTrailEnabled = useMapStore((s) => s.flightTrailEnabled);
  const setVatsimEnabled = useMapStore((s) => s.setVatsimEnabled);
  const setIvaoEnabled = useMapStore((s) => s.setIvaoEnabled);

  const mapStyleUrl = useSettingsStore((s) => s.map.mapStyleUrl);
  const dynamicSkyEnabled = useSettingsStore((s) => s.graphics.dynamicSky);
  const cityLightsEnabled = useSettingsStore((s) => s.graphics.cityLights);
  const landingReportEnabled = useSettingsStore((s) => s.flights.landingReport);
  const landingFlyTo = useSettingsStore((s) => s.flights.landingFlyTo);
  const fmsData = useFlightPlanStore((s) => s.fmsData);

  // Map initialization. The airport click handler needs the map, and the map needs the
  // handler, so the map gets a stable bridge that is pointed at the handler once it exists.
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
  const airportClickRef = useRef<(icao: string, coords: [number, number]) => Promise<void>>(
    async () => {}
  );
  const onAirportClick = useCallback(
    (icao: string, coords: [number, number]) => airportClickRef.current(icao, coords),
    []
  );
  const { mapRef, mapContainerRef } = useMapSetup({
    airports,
    mapStyleUrl,
    onAirportClick,
    flightPlan: fmsData,
  });

  const { handleAirportClick, framePendingAirport } = useAirportSelection({
    mapRef,
    airports,
    layerVisibility,
  });
  useEffect(() => {
    airportClickRef.current = handleAirportClick;
  }, [handleAirportClick]);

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

  const { data: navData, location: navDataLocation } = useSelectedAirportNavData();

  const { data: vatsimData } = useVatsimQuery(vatsimEnabled);
  const { data: vatsimSectorResult } = useVatsimSectorQuery(vatsimEnabled);

  // The two networks never show together; the store switches one off when the other goes on.
  const {
    network: activeNetwork,
    pilots: networkPilots,
    stations: networkStations,
  } = useNetworkTraffic();
  const basemapTheme = useMemo(() => getBasemapTheme(mapStyleUrl), [mapStyleUrl]);

  // The ownship: live position, aircraft layer, follow mode
  const { isXPlaneConnected, showPlaneTracker, handleTogglePlaneTracker, handleCenterPlane } =
    usePlaneTracker(mapRef);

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

  // Installed scenery as tile squares, asked for from the add-on manager
  useSceneryCoverageSync({ mapRef, theme: basemapTheme });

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

  // The loaded plan on the map and its camera moves
  const { fitPlan, refitPlanIfUntouched, handleWaypointClick } = useFlightPlanCamera(mapRef);

  // The panels' padding on the map. A camera move that waits for the padding (an airport
  // select that opens the panel) goes first; otherwise a fitted plan is refitted to the
  // area that is left.
  useMapPadding({
    mapRef,
    rootRef: mapRootRef,
    onChange: () => {
      const map = mapRef.current;
      if (!map) return false;
      return framePendingAirport() || refitPlanIfUntouched(map);
    },
  });

  useFirBoundaries(mapRef);
  useBasemapStyleSwitch(mapRef, mapStyleUrl);
  useDebugFeatureClick(mapRef);

  const handleNavLayerToggle = useNavLayerToggle(mapRef);

  useAssistantMapRequests({
    mapRef,
    selectedAirportData,
    selectGateAsStart,
    selectRunwayEndAsStart,
    selectHelipadAsStart,
    placeAtCoordinates: handlePinDropAtCoordinates,
    toggleNavLayer: handleNavLayerToggle,
    fitPlan,
  });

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

  // Track button (bottom-left map control)
  useTrackControl({ mapRef, onToggle: handleTogglePlaneTracker, isConnected: isXPlaneConnected });
  // Vertical profile show/hide button, next to it
  useProfileControl(mapRef);
  // The ball on the map that follows the cursor on the vertical profile
  useProfileHoverSync(mapRef);
  // Start fetching terrain under the plan as soon as there is one, so the profile opens ready
  useRouteTerrain();

  return (
    <div ref={mapRootRef} className="relative h-full w-full overflow-hidden">
      {/* MapLibre container - fills entire viewport */}
      <div className="absolute inset-0">
        <div ref={mapContainerRef} className="h-full w-full" />
      </div>

      {/* Top bar overlay - full width, above the sidebar and the planner so search results stay visible */}
      <div ref={toolbarRef} data-map-dock="top" className="absolute inset-x-0 top-0 z-40">
        <Toolbar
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
      <Suspense fallback={null}>
        <DevDebugOverlay mapRef={mapRef} />
      </Suspense>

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
      <SceneryCoverageCard />
      <NavInfoPopup mapRef={mapRef} airports={airports} />
      {activeNetwork && <NetworkPopup mapRef={mapRef} airports={airports} pilots={networkPilots} />}
      <MapContextMenu mapRef={mapRef} onStartHere={handleStartHere} />
      <MeasureLabel mapRef={mapRef} />

      {/* Flight Info Panel - shows SimBrief data when loaded */}
      <FlightInfoPanel airports={airports} />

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
