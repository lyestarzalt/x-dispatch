import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { NetworkTrafficColorChoice } from '@/components/Map/layers/dynamic/NetworkTrafficLayer';
import {
  DEFAULT_OWNSHIP_STYLE,
  type OwnshipColorScheme,
  type OwnshipSize,
  isOwnshipColorScheme,
} from '@/components/Map/layers/dynamic/ownshipIcon';
import type { AirfieldLightsMode } from '@/lib/airportLights/lightFactor';
import { shownAirportIds } from '@/lib/airports/xplaneCode';
import {
  DEFAULT_FLIGHT_STRIP_FIELDS,
  DEFAULT_FLIGHT_STRIP_ORDER,
  type FlightStripField,
  type FlightStripFields,
  type FlightStripReadout,
  parseFlightStripOrder,
  withFieldVisible,
} from '@/lib/flightStrip/fields';
import {
  DEFAULT_FLIGHT_STRIP_WINDOW_OPTIONS,
  clampFlightStripOpacity,
} from '@/lib/flightStrip/windowOptions';
import type {
  AirwayPreference,
  ApproachPreference,
  RestrictedAirspacePolicy,
} from '@/lib/flightplan/builder/types';
import type { PlanExportFormatId } from '@/lib/flightplan/export/formats';
import {
  DEFAULT_REFERENCE_LABEL_SETTINGS,
  type ReferenceLabelSettings,
} from '@/lib/map/referenceLabelSettings';
import { validateMapStyleUrl } from '@/lib/map/tileUrlToStyle';
import type { ClockMode } from '@/lib/utils/clock';
import type { WeightUnit } from '@/lib/utils/format';
import type {
  AltitudeUnit,
  CoordinateFormat,
  CourseMode,
  DistanceUnit,
  LengthUnit,
  SpeedUnit,
  VerticalSpeedUnit,
} from '@/lib/utils/units';
import { uuid } from '@/lib/utils/uuid';
import { XPLANE_WEB_API_PORT } from '@/lib/xplaneServices/client/port';
import type { LaunchEnvVar } from '@/lib/xplaneServices/launch/launchEnv';
import type { Feet, Minutes, NauticalMiles } from '@/types/units';

export type FontSize = 'small' | 'medium' | 'large';

const FONT_SIZE_MAP: Record<FontSize, string> = {
  small: '14px',
  medium: '16px',
  large: '18px',
};

function applyFontSize(size: FontSize) {
  document.documentElement.style.fontSize = FONT_SIZE_MAP[size];
}

export interface MapStyle {
  id: string;
  name: string;
  url: string;
}

export const MAP_STYLE_PRESETS: ReadonlyArray<MapStyle> = [
  {
    id: 'carto-dark',
    name: 'Dark',
    url: 'https://tiles.openfreemap.org/styles/dark',
  },
  {
    id: 'ofm-liberty',
    name: 'Light + 3D',
    url: 'https://tiles.openfreemap.org/styles/liberty',
  },
  {
    id: 'carto-positron',
    name: 'Light',
    url: 'https://tiles.openfreemap.org/styles/positron',
  },
  {
    id: 'esri-satellite',
    name: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  },
];

const DEFAULT_MAP_STYLE_URL =
  MAP_STYLE_PRESETS.find((s) => s.id === 'carto-dark')?.url ?? MAP_STYLE_PRESETS[0]?.url ?? '';

export interface MapSettings {
  navDataRadiusNm: NauticalMiles;
  vatsimRefreshInterval: number;
  mapStyleUrl: string;
  /** User-added custom map styles, rendered alongside MAP_STYLE_PRESETS in the picker. */
  userMapStyles: MapStyle[];
  idleOrbitEnabled: boolean;
  /** Labels and borders drawn over image basemaps, which carry none of their own. */
  referenceLabels: ReferenceLabelSettings;
  units: {
    distance: DistanceUnit;
    altitude: AltitudeUnit;
    /** Runway length, gate width, taxi distance. */
    length: LengthUnit;
    speed: SpeedUnit;
    verticalSpeed: VerticalSpeedUnit;
    weight: WeightUnit;
    coordinates: CoordinateFormat;
    course: CourseMode;
  };
}

export interface FmsExportTarget {
  /** Stable react key + edit/delete handle */
  id: string;
  /** SimBrief `fms_downloads` key (e.g. 'xpn', 'tfd'). Free-form for forward-compat. */
  formatKey: string;
  /** User-editable; pre-fills from FMS_FORMATS label on add */
  label: string;
  /** Absolute path picked via OS dialog */
  folderPath: string;
}

export interface SimBriefSettings {
  pilotId: string;
  fmsExportTargets: FmsExportTarget[];
}

/** Interface Zoom bounds, shared by the Settings slider and the View menu. */
export const ZOOM_LEVEL_RANGE = { min: 0.7, max: 1.3, step: 0.1 } as const;

export interface AppearanceSettings {
  fontSize: FontSize;
  /** Zoom factor for the entire UI (0.7–1.3, default 1.0) */
  zoomLevel: number;
  debugOverlay: boolean;
  /** Toolbar clock readout: Zulu (UTC) or the machine's local time. */
  clockMode: ClockMode;
}

export interface FlightStripSettings {
  /** Size of the strip on the map, 1 to 2 times its base size. */
  scale: number;
  /** Per-panel opacity, 0.3 to 1. */
  taxiMapOpacity: number;
  flightMapOnTakeoff: boolean;
  opacity: number;
  /** The detached window lets clicks through to the simulator. */
  locked: boolean;
  /** The detached window stays above a fullscreen simulator. */
  alwaysOnTop: boolean;
  /** Open the detached window when X-Plane connects. */
  autoOpen: boolean;
  /** Readouts shown on the map strip and in the detached window. */
  fields: FlightStripFields;
  /** Every readout, shown or not, left to right. */
  order: FlightStripReadout[];
  /** Scrolling over a selected value turns that knob in X-Plane. */
  wheelAdjust: boolean;
}

export interface GraphicsSettings {
  /** Approach light sequenced flash animation */
  approachLightAnimation: boolean;
  /** Sky colours, globe lighting and hillshade follow the sun. */
  dynamicSky: boolean;
  /** Cities and roads glow on the night side. */
  cityLights: boolean;
  /** Drive the sun from the simulator clock while X-Plane is connected. */
  followSimTime: boolean;
  /** Wind streaks, rain, snow and fog over the selected airport. */
  groundWeather: boolean;
  /** Airfield fixtures: follow the sun, always lit, or hidden. */
  airfieldLights: AirfieldLightsMode;
  /** On-screen size of the own-aircraft symbol, the same at every zoom. */
  ownshipSize: OwnshipSize;
  /** Colours of the own-aircraft symbol, picked to stand out on the pilot's basemap. */
  ownshipColor: OwnshipColorScheme;
  /** Ground shadow and drop line under the own-aircraft symbol, growing with height above ground. */
  ownshipAltitudeCues: boolean;
  /** Colour of VATSIM and IVAO pilots: each network's own, or one colour for both. */
  networkTrafficColor: NetworkTrafficColorChoice;
}

export interface PlannerSettings {
  /** The format the planner's Save button writes; the menu offers the rest. */
  exportFormat: PlanExportFormatId;
  /** Save opens the name and format dialog instead of writing ORIGDEST straight away. */
  askFileName: boolean;
  /** Which airway family the auto router leans to. */
  airways: AirwayPreference;
  /** Let the auto router cut a long detour with direct legs between fixes. */
  directLegs: boolean;
  /** Final reserve in the block fuel estimate. */
  reserveMinutes: Minutes;
  /** Contingency on the trip fuel in the estimate, percent. */
  contingencyPercent: number;
  /** Ground idle before takeoff, turned into taxi fuel with the aircraft's profile. */
  taxiMinutes: Minutes;
  /** Fly the plan in the forecast upper winds (Open-Meteo) instead of still air. */
  windsAloft: boolean;
  /** Fill empty SID, STAR and approach slots the way a dispatcher would. */
  suggestProcedures: boolean;
  /** Pick an alternate when the arrival is set. */
  suggestAlternate: boolean;
  /** Show the into-wind runway under the runway picker when the METAR says so. */
  windRunwayHint: boolean;
  /** Build an airway route as soon as both airports are set. */
  autoRouteNewPlan: boolean;
  /** The suggested cruise never goes above this; null for the class cap alone. */
  maxCruiseAltitudeFt: Feet | null;
  /** How far from the arrival the suggested alternate may be. */
  alternateMaxNm: NauticalMiles;
  /** Which approach type the suggestion takes first. */
  approachPreference: ApproachPreference;
  /** Cross restricted areas on airways, or route round them. */
  restrictedAirspace: RestrictedAirspacePolicy;
}

export interface FlightsSettings {
  /** Record every flight while X-Plane is connected. */
  recording: boolean;
  /** Show the landing card on the map after touchdown. */
  landingReport: boolean;
  /** Move the camera to the touchdown point when the card appears. */
  landingFlyTo: boolean;
  /** OS notification for a landing while the app window is hidden. */
  landingNotification: boolean;
}

export interface LauncherSettings {
  closeOnLaunch: boolean;
  customLaunchArgs: string[];
  /** Port of X-Plane's web server; passed to X-Plane on cold start and used by every client. */
  webApiPort: number;
  /** Environment variables set for X-Plane on every cold start. */
  launchEnv: LaunchEnvVar[];
}

export interface SupportSettings {
  /** User permanently dismissed the support prompt */
  promptDismissed: boolean;
}

/** Window behaviour main applies; see lib/nativeShell/desktopPrefs. */
export interface DesktopSettings {
  /** macOS: closing the window keeps the app running in the Dock. */
  keepRunningOnClose: boolean;
  /** Windows: closing the window keeps the app running in the tray. Off unless the pilot asks. */
  closeToTray: boolean;
  /** Bounce the Dock icon or flash the taskbar when something finishes in the background. */
  attention: boolean;
  /** Recent airports in the Dock menu and the Windows jump list. */
  recentAirportsMenu: boolean;
}

/** What the pilot's Discord profile shows; see lib/discordPresence. */
export interface DiscordSettings {
  /** Show "Playing X-Dispatch" while the app runs. */
  presence: boolean;
  /** Also show the route and the aircraft type. */
  flightDetails: boolean;
}

export interface AirportsSettings {
  /** ICAOs the user has starred, uppercase, insertion order. */
  favoriteIcaos: string[];
  /** ICAO of the user's home airport, or null. Independent of favoriteIcaos. */
  homeIcao: string | null;
  /** When true and homeIcao is set, frame & open the home airport on app launch. */
  autoNavigateHomeOnStart: boolean;
}

interface SettingsState {
  map: MapSettings;
  simbrief: SimBriefSettings;
  appearance: AppearanceSettings;
  graphics: GraphicsSettings;
  launcher: LauncherSettings;
  flights: FlightsSettings;
  planner: PlannerSettings;
  support: SupportSettings;
  airports: AirportsSettings;
  desktop: DesktopSettings;
  discord: DiscordSettings;
  flightStrip: FlightStripSettings;
  updateMapSettings: (settings: Partial<MapSettings>) => void;
  addUserMapStyle: (style: MapStyle) => void;
  removeUserMapStyle: (id: string) => void;
  updateSimbriefSettings: (settings: Partial<SimBriefSettings>) => void;
  addFmsExportTarget: (target: Omit<FmsExportTarget, 'id'>) => string;
  updateFmsExportTarget: (id: string, patch: Partial<Omit<FmsExportTarget, 'id'>>) => void;
  removeFmsExportTarget: (id: string) => void;
  updateGraphicsSettings: (settings: Partial<GraphicsSettings>) => void;
  updateLauncherSettings: (settings: Partial<LauncherSettings>) => void;
  updateFlightsSettings: (settings: Partial<FlightsSettings>) => void;
  updatePlannerSettings: (settings: Partial<PlannerSettings>) => void;
  updateSupportSettings: (settings: Partial<SupportSettings>) => void;
  updateAirportsSettings: (settings: Partial<AirportsSettings>) => void;
  updateDesktopSettings: (settings: Partial<DesktopSettings>) => void;
  updateDiscordSettings: (settings: Partial<DiscordSettings>) => void;
  toggleFavoriteAirport: (icao: string) => void;
  removeFavoriteAirport: (icao: string) => void;
  setHomeAirport: (icao: string | null) => void;
  /**
   * Moves favourites and the home airport saved under an apt.dat header ID to
   * the code the airport is shown under now. Called with each airport list.
   */
  adoptShownAirportCodes: (airports: readonly { icao: string; aptId?: string }[]) => void;
  setFontSize: (size: FontSize) => void;
  setZoomLevel: (level: number) => void;
  setDebugOverlay: (enabled: boolean) => void;
  setClockMode: (mode: ClockMode) => void;
  setFlightStripScale: (scale: number) => void;
  setFlightStripOpacity: (opacity: number) => void;
  updateFlightStripSettings: (
    settings: Partial<
      Pick<
        FlightStripSettings,
        | 'alwaysOnTop'
        | 'autoOpen'
        | 'locked'
        | 'wheelAdjust'
        | 'taxiMapOpacity'
        | 'flightMapOnTakeoff'
      >
    >
  ) => void;
  toggleFlightStripLock: () => void;
  /** Ignored when it would hide the last readout. */
  setFlightStripField: (field: FlightStripField, visible: boolean) => void;
  setFlightStripOrder: (order: FlightStripReadout[]) => void;
  resetToDefaults: () => void;
}

const DEFAULT_MAP_SETTINGS: MapSettings = {
  navDataRadiusNm: 100,
  vatsimRefreshInterval: 15,
  mapStyleUrl: DEFAULT_MAP_STYLE_URL,
  userMapStyles: [],
  idleOrbitEnabled: false,
  referenceLabels: DEFAULT_REFERENCE_LABEL_SETTINGS,
  units: {
    distance: 'nm',
    altitude: 'ft',
    length: 'ft',
    speed: 'kts',
    verticalSpeed: 'fpm',
    weight: 'lbs',
    coordinates: 'decimal',
    course: 'magnetic',
  },
};

const DEFAULT_SIMBRIEF_SETTINGS: SimBriefSettings = {
  pilotId: '',
  fmsExportTargets: [],
};

const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  fontSize: 'medium',
  zoomLevel: 1.0,
  debugOverlay: false,
  clockMode: 'zulu',
};

function applyZoomLevel(level: number) {
  window.appAPI?.setZoomFactor(level);
}

const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  approachLightAnimation: true,
  dynamicSky: true,
  cityLights: true,
  followSimTime: true,
  groundWeather: true,
  airfieldLights: 'on',
  ownshipSize: DEFAULT_OWNSHIP_STYLE.size,
  ownshipColor: DEFAULT_OWNSHIP_STYLE.color,
  ownshipAltitudeCues: DEFAULT_OWNSHIP_STYLE.altitudeCues,
  networkTrafficColor: 'network',
};

const DEFAULT_LAUNCHER_SETTINGS: LauncherSettings = {
  closeOnLaunch: false,
  customLaunchArgs: [],
  webApiPort: XPLANE_WEB_API_PORT,
  launchEnv: [],
};

const DEFAULT_PLANNER_SETTINGS: PlannerSettings = {
  exportFormat: 'xplane',
  askFileName: false,
  airways: 'cruise',
  directLegs: true,
  reserveMinutes: 45,
  contingencyPercent: 5,
  taxiMinutes: 10,
  windsAloft: true,
  suggestProcedures: true,
  suggestAlternate: true,
  windRunwayHint: true,
  autoRouteNewPlan: true,
  maxCruiseAltitudeFt: null,
  alternateMaxNm: 150,
  approachPreference: 'precision',
  restrictedAirspace: 'cross',
};

const DEFAULT_FLIGHTS_SETTINGS: FlightsSettings = {
  recording: true,
  landingReport: true,
  landingFlyTo: true,
  landingNotification: true,
};

const DEFAULT_SUPPORT_SETTINGS: SupportSettings = {
  promptDismissed: false,
};

export const DEFAULT_DISCORD_SETTINGS: DiscordSettings = {
  presence: true,
  flightDetails: false,
};

const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  keepRunningOnClose: true,
  closeToTray: false,
  attention: true,
  recentAirportsMenu: true,
};

const DEFAULT_FLIGHT_STRIP_SETTINGS: FlightStripSettings = {
  scale: 1,
  opacity: 1,
  taxiMapOpacity: 1,
  flightMapOnTakeoff: false,
  locked: DEFAULT_FLIGHT_STRIP_WINDOW_OPTIONS.locked,
  alwaysOnTop: DEFAULT_FLIGHT_STRIP_WINDOW_OPTIONS.alwaysOnTop,
  autoOpen: false,
  fields: DEFAULT_FLIGHT_STRIP_FIELDS,
  order: [...DEFAULT_FLIGHT_STRIP_ORDER],
  wheelAdjust: true,
};

function clampFlightStripScale(scale: number): number {
  const safe = Number.isFinite(scale) ? scale : 1;
  return Math.round(Math.max(1, Math.min(2, safe)) * 100) / 100;
}

const DEFAULT_AIRPORTS_SETTINGS: AirportsSettings = {
  favoriteIcaos: [],
  homeIcao: null,
  autoNavigateHomeOnStart: true,
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      map: DEFAULT_MAP_SETTINGS,
      simbrief: DEFAULT_SIMBRIEF_SETTINGS,
      appearance: DEFAULT_APPEARANCE_SETTINGS,
      graphics: DEFAULT_GRAPHICS_SETTINGS,
      launcher: DEFAULT_LAUNCHER_SETTINGS,
      flights: DEFAULT_FLIGHTS_SETTINGS,
      planner: DEFAULT_PLANNER_SETTINGS,
      support: DEFAULT_SUPPORT_SETTINGS,
      airports: DEFAULT_AIRPORTS_SETTINGS,
      desktop: DEFAULT_DESKTOP_SETTINGS,
      discord: DEFAULT_DISCORD_SETTINGS,
      flightStrip: DEFAULT_FLIGHT_STRIP_SETTINGS,

      updateMapSettings: (settings) =>
        set((state) => ({
          map: { ...state.map, ...settings },
        })),

      addUserMapStyle: (style) =>
        set((state) => {
          // Validate at the boundary — reject malformed URLs no matter who calls.
          if (validateMapStyleUrl(style.url) !== null) return state;
          // Defensive fallback: persisted users from before v20 may not have the field.
          const current = state.map.userMapStyles ?? [];
          // Skip duplicates by URL — the picker doesn't need two entries for the same target.
          if (current.some((s) => s.url === style.url)) {
            return current === state.map.userMapStyles
              ? state
              : { map: { ...state.map, userMapStyles: current } };
          }
          return {
            map: { ...state.map, userMapStyles: [...current, style] },
          };
        }),

      removeUserMapStyle: (id) =>
        set((state) => {
          const current = state.map.userMapStyles ?? [];
          const next = current.filter((s) => s.id !== id);
          if (next.length === current.length) return state;
          // If the user is currently using the style they're deleting, fall back to the
          // default preset so the map doesn't render a phantom URL.
          const removed = current.find((s) => s.id === id);
          const mapStyleUrl =
            removed && state.map.mapStyleUrl === removed.url
              ? DEFAULT_MAP_STYLE_URL
              : state.map.mapStyleUrl;
          return {
            map: { ...state.map, userMapStyles: next, mapStyleUrl },
          };
        }),

      updateSimbriefSettings: (settings) =>
        set((state) => ({
          simbrief: { ...state.simbrief, ...settings },
        })),

      addFmsExportTarget: (target) => {
        const id = uuid();
        set((state) => ({
          simbrief: {
            ...state.simbrief,
            fmsExportTargets: [...state.simbrief.fmsExportTargets, { id, ...target }],
          },
        }));
        return id;
      },

      updateFmsExportTarget: (id, patch) =>
        set((state) => ({
          simbrief: {
            ...state.simbrief,
            fmsExportTargets: state.simbrief.fmsExportTargets.map((t) =>
              t.id === id ? { ...t, ...patch } : t
            ),
          },
        })),

      removeFmsExportTarget: (id) =>
        set((state) => ({
          simbrief: {
            ...state.simbrief,
            fmsExportTargets: state.simbrief.fmsExportTargets.filter((t) => t.id !== id),
          },
        })),

      updateGraphicsSettings: (settings) =>
        set((state) => ({
          graphics: { ...state.graphics, ...settings },
        })),

      updateLauncherSettings: (settings) =>
        set((state) => ({
          launcher: { ...state.launcher, ...settings },
        })),
      updateFlightsSettings: (settings) =>
        set((state) => ({
          flights: { ...state.flights, ...settings },
        })),

      updatePlannerSettings: (settings) =>
        set((state) => ({
          planner: { ...state.planner, ...settings },
        })),

      updateSupportSettings: (settings) =>
        set((state) => ({
          support: { ...state.support, ...settings },
        })),

      updateDesktopSettings: (settings) =>
        set((state) => ({
          desktop: { ...state.desktop, ...settings },
        })),

      updateDiscordSettings: (settings) =>
        set((state) => ({
          discord: { ...state.discord, ...settings },
        })),

      updateAirportsSettings: (settings) =>
        set((state) => ({
          airports: { ...state.airports, ...settings },
        })),

      toggleFavoriteAirport: (icao) =>
        set((state) => {
          const upper = icao.toUpperCase();
          const current = state.airports.favoriteIcaos;
          const next = current.includes(upper)
            ? current.filter((id) => id !== upper)
            : [...current, upper];
          return { airports: { ...state.airports, favoriteIcaos: next } };
        }),

      removeFavoriteAirport: (icao) =>
        set((state) => {
          const upper = icao.toUpperCase();
          const current = state.airports.favoriteIcaos;
          if (!current.includes(upper)) return state;
          return {
            airports: {
              ...state.airports,
              favoriteIcaos: current.filter((id) => id !== upper),
            },
          };
        }),

      setHomeAirport: (icao) =>
        set((state) => ({
          airports: { ...state.airports, homeIcao: icao ? icao.toUpperCase() : null },
        })),

      adoptShownAirportCodes: (airports) =>
        set((state) => {
          const { favoriteIcaos, homeIcao } = state.airports;
          const favorites = shownAirportIds(favoriteIcaos, airports);
          const home = homeIcao ? (shownAirportIds([homeIcao], airports)[0] ?? homeIcao) : null;
          if (favorites === favoriteIcaos && home === homeIcao) return state;
          return {
            airports: { ...state.airports, favoriteIcaos: [...favorites], homeIcao: home },
          };
        }),

      setFontSize: (size: FontSize) => {
        applyFontSize(size);
        set((state) => ({ appearance: { ...state.appearance, fontSize: size } }));
      },

      setZoomLevel: (level: number) => {
        const safe = Number.isFinite(level) ? level : 1.0;
        const clamped = Math.round(Math.max(70, Math.min(130, safe * 100))) / 100;
        applyZoomLevel(clamped);
        set((state) => ({ appearance: { ...state.appearance, zoomLevel: clamped } }));
      },

      setDebugOverlay: (enabled: boolean) =>
        set((state) => ({ appearance: { ...state.appearance, debugOverlay: enabled } })),

      setClockMode: (mode: ClockMode) =>
        set((state) => ({ appearance: { ...state.appearance, clockMode: mode } })),

      setFlightStripScale: (scale: number) =>
        set((state) => ({
          flightStrip: { ...state.flightStrip, scale: clampFlightStripScale(scale) },
        })),

      setFlightStripOpacity: (opacity: number) =>
        set((state) => ({
          flightStrip: { ...state.flightStrip, opacity: clampFlightStripOpacity(opacity) },
        })),

      updateFlightStripSettings: (settings) =>
        set((state) => ({ flightStrip: { ...state.flightStrip, ...settings } })),

      toggleFlightStripLock: () =>
        set((state) => ({
          flightStrip: { ...state.flightStrip, locked: !state.flightStrip.locked },
        })),

      setFlightStripField: (field, visible) =>
        set((state) => ({
          flightStrip: {
            ...state.flightStrip,
            fields: withFieldVisible(state.flightStrip.fields, field, visible),
          },
        })),

      setFlightStripOrder: (order) =>
        set((state) => ({
          flightStrip: { ...state.flightStrip, order: parseFlightStripOrder(order) },
        })),

      resetToDefaults: () => {
        applyFontSize(DEFAULT_APPEARANCE_SETTINGS.fontSize);
        applyZoomLevel(DEFAULT_APPEARANCE_SETTINGS.zoomLevel);
        set({
          map: DEFAULT_MAP_SETTINGS,
          simbrief: DEFAULT_SIMBRIEF_SETTINGS,
          appearance: DEFAULT_APPEARANCE_SETTINGS,
          graphics: DEFAULT_GRAPHICS_SETTINGS,
          launcher: DEFAULT_LAUNCHER_SETTINGS,
          flights: DEFAULT_FLIGHTS_SETTINGS,
          planner: DEFAULT_PLANNER_SETTINGS,
          support: DEFAULT_SUPPORT_SETTINGS,
          airports: DEFAULT_AIRPORTS_SETTINGS,
          desktop: DEFAULT_DESKTOP_SETTINGS,
          discord: DEFAULT_DISCORD_SETTINGS,
          flightStrip: DEFAULT_FLIGHT_STRIP_SETTINGS,
        });
      },
    }),
    {
      name: 'xplane-viz-settings',
      version: 54,
      migrate: (persistedState, version) => migrateSettings(persistedState, version),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyFontSize(state.appearance.fontSize);
          const zoom = state.appearance.zoomLevel;
          applyZoomLevel(Number.isFinite(zoom) ? zoom : 1.0);
        }
      },
    }
  )
);

/**
 * Cascade-style migrations: each step takes the running state and returns
 * the updated state. Zustand's persist calls this ONCE with the source
 * version, so we must apply every step from (version+1) up to current in a
 * single pass. The earlier early-return pattern silently skipped later
 * steps for anyone on an old version, leaving them with missing fields.
 *
 * Exported for direct unit testing.
 */
export function migrateSettings(persistedState: unknown, version: number): SettingsState {
  let state = persistedState as Partial<SettingsState>;

  if (version < 6) {
    state = {
      map: DEFAULT_MAP_SETTINGS,
      simbrief: DEFAULT_SIMBRIEF_SETTINGS,
      appearance: DEFAULT_APPEARANCE_SETTINGS,
    };
  }
  if (version < 7) {
    // Add units preference
    state = {
      ...state,
      map: { ...state.map!, units: DEFAULT_MAP_SETTINGS.units },
    };
  }
  if (version < 8) {
    // Add SimBrief settings
    state = { ...state, simbrief: DEFAULT_SIMBRIEF_SETTINGS };
  }
  if (version < 9) {
    // Add appearance settings
    state = { ...state, appearance: DEFAULT_APPEARANCE_SETTINGS };
  }
  if (version < 11) {
    // Add launcher settings
    state = { ...state, launcher: DEFAULT_LAUNCHER_SETTINGS };
  }
  if (version < 12) {
    // Add idle orbit setting (default off)
    state = {
      ...state,
      map: { ...state.map!, idleOrbitEnabled: false },
    };
  }
  if (version < 13) {
    // Add zoom level to appearance
    state = {
      ...state,
      appearance: { ...state.appearance!, zoomLevel: 1.0 },
    };
  }
  if (version < 14) {
    state = {
      ...state,
      launcher: { ...state.launcher!, customLaunchArgs: [] },
    };
  }
  if (version < 15) {
    state = {
      ...state,
      appearance: { ...state.appearance!, debugOverlay: false },
    };
  }
  if (version < 16) {
    // Add graphics settings
    state = { ...state, graphics: DEFAULT_GRAPHICS_SETTINGS };
  }
  if (version < 17) {
    // Add taxiwayLightGlow and surfaceDetail to graphics
    state = {
      ...state,
      graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics },
    };
  }
  if (version < 18) {
    // Add support settings
    state = { ...state, support: DEFAULT_SUPPORT_SETTINGS };
  }
  if (version < 19) {
    // Map style picker redesign — roll dropped styles forward to CARTO Positron.
    const droppedUrls = new Set([
      'https://tiles.openfreemap.org/styles/bright',
      'https://tiles.openfreemap.org/styles/positron',
      'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
    ]);
    const positronUrl = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
    if (state.map?.mapStyleUrl && droppedUrls.has(state.map.mapStyleUrl)) {
      state = {
        ...state,
        map: { ...state.map, mapStyleUrl: positronUrl },
      };
    }
  }
  if (version < 20) {
    // Add userMapStyles array to MapSettings (custom-URL chip flow).
    state = {
      ...state,
      map: { ...state.map!, userMapStyles: state.map?.userMapStyles ?? [] },
    };
  }
  if (version < 21) {
    // Add fmsExportTargets to SimBriefSettings (drop SimBrief OFP files into addon folders).
    state = {
      ...state,
      simbrief: { ...state.simbrief!, fmsExportTargets: [] },
    };
  }
  if (version < 22) {
    // Add favorites/home airport settings.
    state = { ...state, airports: DEFAULT_AIRPORTS_SETTINGS };
  }
  if (version < 24) {
    // taxiwayLightGlow setting removed — the taxiway lights layer was
    // dropped entirely (lights are too small at usable zoom to be worth
    // the cost). Strip the orphan field if present.
    if (state.graphics && 'taxiwayLightGlow' in state.graphics) {
      const { taxiwayLightGlow: _drop, ...rest } = state.graphics as GraphicsSettings & {
        taxiwayLightGlow?: boolean;
      };
      void _drop;
      state = { ...state, graphics: rest };
    }
  }
  if (version < 25) {
    // Sun-driven sky, city lights and the simulator clock source.
    state = {
      ...state,
      graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics },
    };
  }
  if (version < 26) {
    state = { ...state, flights: { ...DEFAULT_FLIGHTS_SETTINGS, ...state.flights } };
  }

  if (version < 27) {
    state = { ...state, graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics } };
  }
  if (version < 28) {
    // Toolbar clock: Zulu / local readout preference.
    state = { ...state, appearance: { ...DEFAULT_APPEARANCE_SETTINGS, ...state.appearance } };
  }
  if (version < 29) {
    // Unit system: distance/altitude/speed/verticalSpeed/coordinates preferences.
    // Defaults match what was hardcoded app-wide before this version, so existing
    // users see no visual change until they open the new Units settings section.
    // `weight` is preserved, not reset — it's the one unit preference that already existed.
    state = {
      ...state,
      map: {
        ...state.map!,
        units: {
          distance: 'nm',
          altitude: 'ft',
          speed: 'kts',
          verticalSpeed: 'fpm',
          weight: state.map!.units.weight,
          coordinates: 'decimal',
          // Not set until later steps — forward-referenced only so this object
          // literal satisfies MapSettings['units'] (which requires them).
          // Any pre-v30 blob gets real values from the v30 and v45 steps below.
          course: state.map!.units.course,
          length: state.map!.units.length,
        },
      },
    };
  }
  if (version < 30) {
    // Course display preference: magnetic / true / both (R2, magnetic model).
    state = {
      ...state,
      map: { ...state.map!, units: { ...state.map!.units, course: 'magnetic' } },
    };
  }

  if (version < 31) {
    state = {
      ...state,
      // Moved into `flightStrip` at v37.
      appearance: { ...state.appearance!, flightStripScale: 1 } as AppearanceSettings,
    };
  }

  if (version < 32) {
    // CARTO watermarks keyless tiles; its two themes move to the OpenFreeMap equivalents.
    const replacements: Record<string, string> = {
      'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json':
        'https://tiles.openfreemap.org/styles/dark',
      'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json':
        'https://tiles.openfreemap.org/styles/positron',
    };
    const next = state.map?.mapStyleUrl ? replacements[state.map.mapStyleUrl] : undefined;
    if (next) state = { ...state, map: { ...state.map!, mapStyleUrl: next } };
  }

  if (version < 33) {
    state = {
      ...state,
      // Moved into `flightStrip` at v37.
      appearance: { ...state.appearance!, flightStripOpacity: 1 } as AppearanceSettings,
    };
  }

  if (version < 34) {
    state = { ...state, desktop: { ...DEFAULT_DESKTOP_SETTINGS } };
  }

  if (version < 35) {
    // Surface detail is gone: curves are now sampled to a fixed chord error,
    // which is both smoother than the old "high" and lighter than "low".
    const { surfaceDetail: _dropped, ...graphics } = (state.graphics ?? {}) as Record<
      string,
      unknown
    >;
    state = { ...state, graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...graphics } };
  }

  if (version < 36) {
    state = {
      ...state,
      map: { ...state.map!, referenceLabels: DEFAULT_REFERENCE_LABEL_SETTINGS },
    };
  }

  if (version < 37) {
    // The strip's size and opacity leave Appearance for the strip's own settings.
    const {
      flightStripScale: scale,
      flightStripOpacity: opacity,
      ...appearance
    } = (state.appearance ?? {}) as AppearanceSettings & {
      flightStripScale?: unknown;
      flightStripOpacity?: unknown;
    };
    state = {
      ...state,
      appearance,
      flightStrip: {
        ...DEFAULT_FLIGHT_STRIP_SETTINGS,
        scale: typeof scale === 'number' ? clampFlightStripScale(scale) : 1,
        opacity: typeof opacity === 'number' ? clampFlightStripOpacity(opacity) : 1,
      },
    };
  }

  if (version < 38) {
    // Own-aircraft symbol size and colours.
    state = { ...state, graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics } };
  }

  if (version < 39) {
    // The dark-with-cyan-edge scheme is gone; anything unknown takes the default. Orange was
    // still a scheme at this version and is renamed by the v41 step, so it passes through.
    const graphics = { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics };
    const colour = graphics.ownshipColor as string;
    if (!isOwnshipColorScheme(colour) && colour !== 'orange') {
      graphics.ownshipColor = DEFAULT_GRAPHICS_SETTINGS.ownshipColor;
    }
    state = { ...state, graphics };
  }

  if (version < 40) {
    // Readouts in the pilot's own order.
    state = {
      ...state,
      flightStrip: {
        ...DEFAULT_FLIGHT_STRIP_SETTINGS,
        ...state.flightStrip,
        order: parseFlightStripOrder(state.flightStrip?.order),
      },
    };
  }

  if (version < 41) {
    // Orange sat next to the sim traffic's amber; it is red now.
    const graphics = { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics };
    if ((graphics.ownshipColor as string) === 'orange') graphics.ownshipColor = 'red';
    state = { ...state, graphics };
  }
  if (version < 42) {
    state = {
      ...state,
      launcher: { ...DEFAULT_LAUNCHER_SETTINGS, ...state.launcher },
    };
  }
  if (version < 43) {
    state = {
      ...state,
      flightStrip: { ...state.flightStrip!, wheelAdjust: true },
    };
  }
  if (version < 44) {
    state = {
      ...state,
      launcher: { ...state.launcher!, launchEnv: [] },
    };
  }
  if (version < 45) {
    // Ground lengths (runway, gate, taxi) split from altitude. They followed the
    // altitude unit until now, so start from it and nothing changes on screen.
    const units = state.map?.units;
    if (units) {
      state = {
        ...state,
        map: { ...state.map!, units: { ...units, length: units.altitude ?? 'ft' } },
      };
    }
  }
  if (version < 46) {
    state = {
      ...state,
      graphics: { ...DEFAULT_GRAPHICS_SETTINGS, ...state.graphics, networkTrafficColor: 'network' },
    };
  }

  if (version < 47) {
    state = {
      ...state,
      flightStrip: {
        ...DEFAULT_FLIGHT_STRIP_SETTINGS,
        ...state.flightStrip,
        taxiMapOpacity: clampFlightStripOpacity(state.flightStrip?.opacity ?? 1),
        flightMapOnTakeoff: false,
      },
    };
  }

  if (version < 48) {
    state = { ...state, planner: { ...DEFAULT_PLANNER_SETTINGS, ...state.planner } };
  }

  // 48 shipped only the save options; 49 adds the routing, fuel and new-plan options.
  if (version < 49) {
    state = { ...state, planner: { ...DEFAULT_PLANNER_SETTINGS, ...state.planner } };
  }

  // 50 adds the routing policy, the cruise ceiling, the alternate range and the approach type.
  if (version < 50) {
    state = { ...state, planner: { ...DEFAULT_PLANNER_SETTINGS, ...state.planner } };
  }

  // 51 adds the taxi time of the fuel plan.
  if (version < 51) {
    // v51: taxi time added; the default aircraft class is gone, the class follows the aircraft.
    const { defaultAircraftClass: _dropped, ...planner } = {
      ...DEFAULT_PLANNER_SETTINGS,
      ...(state.planner as Partial<PlannerSettings> & { defaultAircraftClass?: unknown }),
    };
    state = { ...state, planner };
  }
  if (version < 52) {
    // v52: winds aloft added to the planner settings.
    state = { ...state, planner: { ...DEFAULT_PLANNER_SETTINGS, ...state.planner } };
  }
  if (version < 53) {
    // v53: Discord presence, on with the app name only.
    state = { ...state, discord: { ...DEFAULT_DISCORD_SETTINGS, ...state.discord } };
  }
  if (version < 54) {
    // v54: Windows can keep the app in the tray when its window is closed; off until asked for.
    state = { ...state, desktop: { ...DEFAULT_DESKTOP_SETTINGS, ...state.desktop } };
  }
  return state as SettingsState;
}

export function initializeFontSize() {
  const { fontSize } = useSettingsStore.getState().appearance;
  applyFontSize(fontSize);
}
