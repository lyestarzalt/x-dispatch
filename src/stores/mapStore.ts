import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { MeasureSnap } from '@/lib/measure/measureLabel';
import {
  AirwaysMode,
  DEFAULT_LAYER_VISIBILITY,
  DEFAULT_NAV_VISIBILITY,
  DEFAULT_RANGE_RINGS_DURATION,
  LayerVisibility,
  NavLayerVisibility,
} from '@/types/layers';
import type { RangeRingCategory } from '@/types/layers';
import type { AirportStaffing, NetworkId } from '@/types/networkTraffic';
import type { Degrees, Feet, Meters, TrueDegrees } from '@/types/units';

export interface FeatureDebugInfo {
  type: 'line' | 'sign' | 'gate' | 'runway' | 'taxiway' | 'unknown';
  name?: string;
  properties: Record<string, unknown>;
  coordinates?: [number, number] | [number, number][];
  rawData?: string;
}

/** The spot the user right-clicked on the map, while its menu is open. */
export interface MapContextPoint {
  longitude: number;
  latitude: number;
  /** Screen pixel inside the map container, where the menu anchors. */
  x: number;
  y: number;
  /** Terrain elevation in metres at the point, null when terrain is off. */
  elevationM: Meters | null;
  /** Navaid, plan waypoint or airport under the cursor; the point is moved onto it. */
  snap: MeasureSnap | null;
  /** The right-click landed on the measurement line. */
  onMeasureLine: boolean;
  /** Index of the measurement vertex under the cursor, when any. */
  measureVertexIndex: number | null;
}

/** A navaid or flight plan waypoint the user clicked on the map. */
export interface NavInfoSelection {
  id: string;
  name?: string;
  /** Badge text: navaid type such as VOR-DME, or WPT for a plain fix. */
  kind: string;
  frequency?: string;
  /** Planned altitude or constraint of a flight plan waypoint. */
  altitudeLabel?: string;
  /** Station elevation of a navaid, feet MSL. */
  elevationFt?: Feet;
  /** Runway served by a localizer. */
  runway?: string;
  /** Published localizer course, degrees true. */
  courseTrue?: TrueDegrees;
  /** Position in the flight plan's waypoint list, for a clicked plan waypoint. */
  routeIndex?: number;
  latitude: number;
  longitude: number;
}

/** The network pilot the user clicked on the map. */
export type NetworkSelection = { kind: 'pilot'; network: NetworkId; id: number };

/**
 * The network pilot the map flies to and circles. `askedAtMs` tells one request from the next
 * for the same pilot.
 */
export interface NetworkPilotView {
  network: NetworkId;
  id: number;
  askedAtMs: number;
}

export interface CursorElevation {
  /**
   * True when the map has terrain set (mercator + user toggle on). Callers
   * use this to decide whether to render an elevation row at all — separate
   * from `valueM`, which is null whenever the cursor isn't over the map.
   */
  supported: boolean;
  /** Last queried elevation in metres, or null if the cursor is off-canvas. */
  valueM: Meters | null;
}

/** A floating map widget that a click can bring above the side cards. */
export type FrontWidget = 'profile' | 'flightStrip';

export type SurfaceTypeFilter = 'paved' | 'unpaved' | 'water' | 'other';

export interface AirportFilterState {
  showLand: boolean;
  showSeaplane: boolean;
  showHeliport: boolean;
  onlyCustom: boolean;
  surfaceTypes: SurfaceTypeFilter[];
  country: string; // 'all' = no filter
  /** Only airports with a CIFP file, so with at least one SID, STAR or approach. */
  onlyWithProcedures: boolean;
}

export const ALL_SURFACE_TYPES: SurfaceTypeFilter[] = ['paved', 'unpaved', 'water', 'other'];

export const DEFAULT_AIRPORT_FILTERS: AirportFilterState = {
  showLand: true,
  showSeaplane: true,
  showHeliport: true,
  onlyCustom: false,
  surfaceTypes: [...ALL_SURFACE_TYPES],
  country: 'all',
  onlyWithProcedures: false,
};

interface MapState {
  layerVisibility: LayerVisibility;
  navVisibility: NavLayerVisibility;
  isNightMode: boolean;
  currentZoom: number;
  mapBearing: number;
  /**
   * Updated on every map frame while the cursor is over terrain. Lives in
   * the store rather than React state so only the compass re-renders.
   */
  cursorElevation: CursorElevation;
  debugEnabled: boolean;
  selectedFeature: FeatureDebugInfo | null;
  navInfo: NavInfoSelection | null;
  networkSelection: NetworkSelection | null;
  networkPilotView: NetworkPilotView | null;
  /** The map looks out from the open airport's control tower. */
  towerViewOn: boolean;
  /** The pilot the tower's binoculars follow; null when they are the user's own. */
  towerFollowId: number | null;
  /** Positions online per airport ICAO on the active network; the tooltip and panel read it. */
  atcStaffing: Record<string, AirportStaffing>;
  contextMenuPoint: MapContextPoint | null;
  vatsimEnabled: boolean;
  ivaoEnabled: boolean;
  /** X-Plane's own AI and plugin traffic from the TCAS target table. */
  simTrafficEnabled: boolean;
  showPlaneTracker: boolean;
  /** When true, map follows plane position and heading */
  followPlane: boolean;
  weatherRadarEnabled: boolean;
  cloudLayerEnabled: boolean;
  /** Draw the recorded track behind the aircraft. */
  flightTrailEnabled: boolean;
  /** The open airport's buildings, drawn as blocks. */
  airportBuildingsEnabled: boolean;
  setAirportBuildingsEnabled: (enabled: boolean) => void;
  /** City pair previewed on the map by the planner's Explore flyout. */
  routePreview: { from: string; to: string } | null;
  airportFilters: AirportFilterState;
  rangeRingsEnabled: boolean;
  rangeRingsDuration: number;
  rangeRingsCategories: RangeRingCategory[];
  flightStripPosition: { x: number; y: number } | null;
  landingCardPosition: { x: number; y: number } | null;
  /** Whether the vertical profile strip is shown under the map while a plan is loaded. */
  profileStripOpen: boolean;
  /** Where the user dragged the profile strip; null means its default place along the bottom. */
  profileStripPosition: { x: number; y: number } | null;
  /**
   * The floating widget last clicked, drawn above the planner and the airport card until one of
   * those is clicked (GitHub #424). Not kept across restarts.
   */
  frontWidget: FrontWidget | null;
  /** The route position under the cursor on the vertical profile, mirrored on the map. */
  profileHover: {
    latitude: number;
    longitude: number;
    altitudeFt: Feet | null;
    headingDeg: Degrees;
  } | null;
  terrainShadingEnabled: boolean;
  terrain3dEnabled: boolean;
  /** Right-drag and touch tilt the map; off keeps it flat, where 3D terrain costs least. */
  mapTiltEnabled: boolean;
  /** Suspend 3D terrain while X-Plane is connected, leaving the video memory to the sim. */
  saveGpuWhileFlying: boolean;

  setLayerVisibility: (visibility: Partial<LayerVisibility>) => void;
  toggleLayer: (layer: keyof LayerVisibility) => void;
  setNavVisibility: (visibility: Partial<NavLayerVisibility>) => void;
  toggleNavLayer: (layer: keyof NavLayerVisibility) => void;
  setAirwaysMode: (mode: AirwaysMode) => void;
  setIsNightMode: (isNight: boolean) => void;
  toggleNightMode: () => void;
  setCurrentZoom: (zoom: number) => void;
  setMapBearing: (bearing: number) => void;
  setCursorElevation: (elevation: CursorElevation) => void;
  setDebugEnabled: (enabled: boolean) => void;
  setSelectedFeature: (feature: FeatureDebugInfo | null) => void;
  setNavInfo: (info: NavInfoSelection | null) => void;
  setNetworkSelection: (selection: NetworkSelection | null) => void;
  /** Flies the map to a pilot and circles it; null ends it. */
  viewNetworkPilot: (pilot: { network: NetworkId; id: number } | null) => void;
  setTowerViewOn: (on: boolean) => void;
  followFromTower: (pilotId: number | null) => void;
  setAtcStaffing: (staffing: Record<string, AirportStaffing>) => void;
  setContextMenuPoint: (point: MapContextPoint | null) => void;
  setVatsimEnabled: (enabled: boolean) => void;
  setIvaoEnabled: (enabled: boolean) => void;
  setSimTrafficEnabled: (enabled: boolean) => void;
  setShowPlaneTracker: (enabled: boolean) => void;
  setFollowPlane: (enabled: boolean) => void;
  setWeatherRadarEnabled: (enabled: boolean) => void;
  setCloudLayerEnabled: (enabled: boolean) => void;
  setFlightTrailEnabled: (enabled: boolean) => void;
  resetLayerVisibility: () => void;
  setAirportFilters: (filters: Partial<AirportFilterState>) => void;
  resetAirportFilters: () => void;

  setRangeRingsEnabled: (enabled: boolean) => void;
  setRangeRingsDuration: (hours: number) => void;
  toggleRangeRingsCategory: (category: RangeRingCategory) => void;

  setRoutePreview: (route: { from: string; to: string } | null) => void;
  setFlightStripPosition: (pos: { x: number; y: number } | null) => void;
  setLandingCardPosition: (pos: { x: number; y: number } | null) => void;
  setProfileStripOpen: (open: boolean) => void;
  setProfileStripPosition: (pos: { x: number; y: number } | null) => void;
  setFrontWidget: (widget: FrontWidget | null) => void;
  setProfileHover: (
    hover: {
      latitude: number;
      longitude: number;
      altitudeFt: Feet | null;
      headingDeg: Degrees;
    } | null
  ) => void;
  setTerrainShadingEnabled: (enabled: boolean) => void;
  setTerrain3dEnabled: (enabled: boolean) => void;
  setMapTiltEnabled: (enabled: boolean) => void;
  setSaveGpuWhileFlying: (enabled: boolean) => void;
}

// zustand's persist middleware calls setItem after EVERY store write, even
// when the persisted slice is untouched. This store also carries per-frame
// transient state (cursor elevation, bearing, zoom), so without this guard a
// mousemove or rotate frame pays a synchronous localStorage write. Skipping
// identical payloads keeps disk writes to actual persisted-field changes.
let lastWritten: string | null = null;
const dedupedLocalStorage = {
  getItem: (name: string): string | null => {
    const value = localStorage.getItem(name);
    lastWritten = value;
    return value;
  },
  setItem: (name: string, value: string): void => {
    if (value === lastWritten) return;
    lastWritten = value;
    localStorage.setItem(name, value);
  },
  removeItem: (name: string): void => {
    lastWritten = null;
    localStorage.removeItem(name);
  },
};

export const useMapStore = create<MapState>()(
  persist(
    (set) => ({
      layerVisibility: DEFAULT_LAYER_VISIBILITY,
      navVisibility: DEFAULT_NAV_VISIBILITY,
      isNightMode: false,
      currentZoom: 2,
      mapBearing: 0,
      cursorElevation: { supported: false, valueM: null },
      debugEnabled: false,
      selectedFeature: null as FeatureDebugInfo | null,
      navInfo: null as NavInfoSelection | null,
      networkSelection: null as NetworkSelection | null,
      networkPilotView: null as NetworkPilotView | null,
      towerViewOn: false,
      towerFollowId: null as number | null,
      atcStaffing: {} as Record<string, AirportStaffing>,
      contextMenuPoint: null as MapContextPoint | null,
      vatsimEnabled: false,
      simTrafficEnabled: false,
      ivaoEnabled: false,
      showPlaneTracker: false,
      followPlane: false,
      weatherRadarEnabled: false,
      cloudLayerEnabled: false,
      flightTrailEnabled: true,
      airportBuildingsEnabled: true,
      routePreview: null as { from: string; to: string } | null,
      airportFilters: DEFAULT_AIRPORT_FILTERS,
      rangeRingsEnabled: false,
      rangeRingsDuration: DEFAULT_RANGE_RINGS_DURATION,
      rangeRingsCategories: ['jet', 'turboprop', 'prop'] as RangeRingCategory[],
      flightStripPosition: null as { x: number; y: number } | null,
      landingCardPosition: null as { x: number; y: number } | null,
      profileStripOpen: true,
      profileStripPosition: null as { x: number; y: number } | null,
      frontWidget: null as FrontWidget | null,
      profileHover: null as {
        latitude: number;
        longitude: number;
        altitudeFt: Feet | null;
        headingDeg: Degrees;
      } | null,
      terrainShadingEnabled: true,
      terrain3dEnabled: true,
      mapTiltEnabled: true,
      saveGpuWhileFlying: true,

      setLayerVisibility: (visibility) =>
        set((state) => ({
          layerVisibility: { ...state.layerVisibility, ...visibility },
        })),

      toggleLayer: (layer) =>
        set((state) => ({
          layerVisibility: {
            ...state.layerVisibility,
            [layer]: !state.layerVisibility[layer],
          },
        })),

      setNavVisibility: (visibility) =>
        set((state) => ({
          navVisibility: { ...state.navVisibility, ...visibility },
        })),

      toggleNavLayer: (layer) =>
        set((state) => ({
          navVisibility: {
            ...state.navVisibility,
            [layer]: !state.navVisibility[layer],
          },
        })),

      setAirwaysMode: (mode) =>
        set((state) => ({
          navVisibility: {
            ...state.navVisibility,
            airwaysMode: mode,
          },
        })),

      setIsNightMode: (isNight) => set({ isNightMode: isNight }),
      toggleNightMode: () => set((state) => ({ isNightMode: !state.isNightMode })),
      setCurrentZoom: (zoom) => set({ currentZoom: zoom }),
      setMapBearing: (bearing) => set({ mapBearing: bearing }),
      setCursorElevation: (elevation) =>
        set((state) =>
          state.cursorElevation.supported === elevation.supported &&
          state.cursorElevation.valueM === elevation.valueM
            ? state
            : { cursorElevation: elevation }
        ),
      setDebugEnabled: (enabled) => set({ debugEnabled: enabled }),
      setSelectedFeature: (feature) => set({ selectedFeature: feature }),
      setNavInfo: (info) => set({ navInfo: info }),
      // The close view belongs to the selected pilot: its card holds the way to end it.
      setNetworkSelection: (selection) =>
        set((state) => {
          const view = state.networkPilotView;
          const kept =
            view !== null &&
            selection?.kind === 'pilot' &&
            selection.network === view.network &&
            selection.id === view.id;
          return { networkSelection: selection, ...(kept ? {} : { networkPilotView: null }) };
        }),
      // One camera: the close view of an aircraft ends the view from the tower, and the other way.
      viewNetworkPilot: (pilot) =>
        set({
          networkPilotView: pilot ? { ...pilot, askedAtMs: Date.now() } : null,
          ...(pilot ? { towerViewOn: false, towerFollowId: null } : {}),
        }),
      setTowerViewOn: (on) =>
        set({ towerViewOn: on, towerFollowId: null, ...(on ? { networkPilotView: null } : {}) }),
      followFromTower: (pilotId) => set({ towerFollowId: pilotId }),
      setAtcStaffing: (staffing) => set({ atcStaffing: staffing }),
      setContextMenuPoint: (point) => set({ contextMenuPoint: point }),
      setVatsimEnabled: (enabled) =>
        set((state) => ({
          vatsimEnabled: enabled,
          ...(enabled && state.ivaoEnabled ? { ivaoEnabled: false } : {}),
        })),
      setIvaoEnabled: (enabled) =>
        set((state) => ({
          ivaoEnabled: enabled,
          ...(enabled && state.vatsimEnabled ? { vatsimEnabled: false } : {}),
        })),
      setSimTrafficEnabled: (enabled) => set({ simTrafficEnabled: enabled }),
      setShowPlaneTracker: (enabled) => set({ showPlaneTracker: enabled }),
      setFollowPlane: (enabled) => set({ followPlane: enabled }),
      setWeatherRadarEnabled: (enabled) => set({ weatherRadarEnabled: enabled }),
      setCloudLayerEnabled: (enabled) => set({ cloudLayerEnabled: enabled }),
      setFlightTrailEnabled: (enabled) => set({ flightTrailEnabled: enabled }),
      setAirportBuildingsEnabled: (enabled) => set({ airportBuildingsEnabled: enabled }),
      resetLayerVisibility: () =>
        set({
          layerVisibility: DEFAULT_LAYER_VISIBILITY,
          navVisibility: DEFAULT_NAV_VISIBILITY,
        }),

      setAirportFilters: (filters) =>
        set((state) => ({
          airportFilters: { ...state.airportFilters, ...filters },
        })),

      resetAirportFilters: () => set({ airportFilters: DEFAULT_AIRPORT_FILTERS }),

      setRangeRingsEnabled: (enabled) => set({ rangeRingsEnabled: enabled }),
      setRangeRingsDuration: (hours) => set({ rangeRingsDuration: hours }),
      toggleRangeRingsCategory: (category) =>
        set((state) => {
          const cats = state.rangeRingsCategories;
          const next = cats.includes(category)
            ? cats.filter((c) => c !== category)
            : [...cats, category];
          return { rangeRingsCategories: next };
        }),

      setRoutePreview: (route) => set({ routePreview: route }),
      setFlightStripPosition: (pos) => set({ flightStripPosition: pos }),
      setLandingCardPosition: (pos) => set({ landingCardPosition: pos }),
      setProfileStripOpen: (open) => set({ profileStripOpen: open }),
      setProfileStripPosition: (pos) => set({ profileStripPosition: pos }),
      setFrontWidget: (widget) => set({ frontWidget: widget }),
      setProfileHover: (hover) => set({ profileHover: hover }),
      setTerrainShadingEnabled: (enabled) => set({ terrainShadingEnabled: enabled }),
      setTerrain3dEnabled: (enabled) => set({ terrain3dEnabled: enabled }),
      setMapTiltEnabled: (enabled) => set({ mapTiltEnabled: enabled }),
      setSaveGpuWhileFlying: (enabled) => set({ saveGpuWhileFlying: enabled }),
    }),
    {
      name: 'xplane-viz-map',
      version: 20,
      storage: createJSONStorage(() => dedupedLocalStorage),
      partialize: (state) => ({
        landingCardPosition: state.landingCardPosition,
        profileStripOpen: state.profileStripOpen,
        profileStripPosition: state.profileStripPosition,
        flightTrailEnabled: state.flightTrailEnabled,
        airportBuildingsEnabled: state.airportBuildingsEnabled,
        simTrafficEnabled: state.simTrafficEnabled,
        layerVisibility: state.layerVisibility,
        navVisibility: state.navVisibility,
        isNightMode: state.isNightMode,
        airportFilters: state.airportFilters,
        rangeRingsEnabled: state.rangeRingsEnabled,
        rangeRingsDuration: state.rangeRingsDuration,
        rangeRingsCategories: state.rangeRingsCategories,
        flightStripPosition: state.flightStripPosition,
        terrainShadingEnabled: state.terrainShadingEnabled,
        terrain3dEnabled: state.terrain3dEnabled,
        mapTiltEnabled: state.mapTiltEnabled,
        saveGpuWhileFlying: state.saveGpuWhileFlying,
      }),
      migrate: migrateMapState,
    }
  )
);

/** Persisted-state migrations; every step runs in turn, no early returns. */
export function migrateMapState(persisted: unknown, version: number): unknown {
  {
    const state = persisted as Record<string, unknown>;
    // Migration from v1 to v2: consolidate navVisibility
    if (version === 1) {
      const oldNav = state.navVisibility as Record<string, unknown> | undefined;
      if (oldNav) {
        const hadNavaids = oldNav.vors || oldNav.ndbs || oldNav.dmes;
        state.navVisibility = {
          navaids: hadNavaids ?? true,
          ils: oldNav.ils ?? true,
          airspaces: oldNav.airspaces ?? true,
          airwaysMode: oldNav.airwaysMode ?? 'off',
        };
      }
    }
    // Migration to v3+: add airportFilters
    if (version < 3) {
      state.airportFilters = DEFAULT_AIRPORT_FILTERS;
    }
    // Migration to v4: remove deprecated filter keys, reset to clean state
    if (version < 4) {
      const old = state.airportFilters as Record<string, unknown> | undefined;
      if (old) {
        delete old.onlyWithIata;
        delete old.showPaved;
        delete old.showUnpaved;
        delete old.minRunways;
      }
      state.airportFilters = { ...DEFAULT_AIRPORT_FILTERS, ...old };
    }
    // Migration to v6: add surfaceTypes and country to airport filters
    if (version < 6) {
      const old = state.airportFilters as Record<string, unknown> | undefined;
      if (old) {
        if (!old.surfaceTypes) old.surfaceTypes = [...ALL_SURFACE_TYPES];
        if (!old.country) old.country = 'all';
      }
      state.airportFilters = { ...DEFAULT_AIRPORT_FILTERS, ...old };
    }
    // Migration to v7: add range rings state
    if (version < 7) {
      if (!state.rangeRingsEnabled) state.rangeRingsEnabled = false;
      if (!state.rangeRingsDuration) state.rangeRingsDuration = DEFAULT_RANGE_RINGS_DURATION;
      if (!state.rangeRingsCategories) state.rangeRingsCategories = ['jet', 'turboprop', 'prop'];
    }
    // Migration to v8: add flight strip position
    if (version < 8) {
      if (state.flightStripPosition === undefined) state.flightStripPosition = null;
    }
    // Migration to v9: add terrain shading toggle
    if (version < 9) {
      if (state.terrainShadingEnabled === undefined) state.terrainShadingEnabled = true;
    }
    // Migration to v10: add 3D terrain toggle (default on, replaces the
    // MapLibre TerrainControl button that used to live on the map).
    if (version < 10) {
      if (state.terrain3dEnabled === undefined) state.terrain3dEnabled = true;
    }
    // Migration to v11: routing network layer, off by default. Persisted
    // layerVisibility from v10 has no such key, which would leave it
    // undefined rather than false.
    if (version < 11) {
      const layers = state.layerVisibility as Record<string, unknown> | undefined;
      if (layers && layers.routingNetwork === undefined) {
        layers.routingNetwork = false;
      }
    }
    // Migration to v12: the day/night overlay is gone, the sun-lit globe
    // atmosphere shows the night side instead.
    if (version < 12) {
      delete state.dayNightEnabled;
    }
    if (version < 13) {
      if (state.flightTrailEnabled === undefined) state.flightTrailEnabled = true;
    }
    if (version < 14) {
      if (state.landingCardPosition === undefined) state.landingCardPosition = null;
    }
    // v15: the vertical profile strip, shown by default
    if (version < 15) {
      if (state.profileStripOpen === undefined) state.profileStripOpen = true;
    }
    // v16: the profile strip can be dragged; null is its default place
    if (version < 16) {
      if (state.profileStripPosition === undefined) state.profileStripPosition = null;
    }
    // v17: the North Atlantic tracks layer, off by default
    if (version < 17) {
      const nav = state.navVisibility as Record<string, unknown> | undefined;
      if (nav && nav.natTracks === undefined) nav.natTracks = false;
    }
    // v18: the instrument-procedures-only airport filter, off by default
    if (version < 18) {
      const filters = state.airportFilters as Record<string, unknown> | undefined;
      if (filters && filters.onlyWithProcedures === undefined) filters.onlyWithProcedures = false;
    }
    // v19: map tilt, on as before, and suspending 3D terrain while X-Plane is connected, on
    if (version < 19) {
      if (state.mapTiltEnabled === undefined) state.mapTiltEnabled = true;
      if (state.saveGpuWhileFlying === undefined) state.saveGpuWhileFlying = true;
    }
    // v20: the open airport's buildings, on by default
    if (version < 20) {
      if (state.airportBuildingsEnabled === undefined) state.airportBuildingsEnabled = true;
    }
    return state;
  }
}
