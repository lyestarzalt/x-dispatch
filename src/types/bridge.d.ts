/**
 * Types of the window.*API surface. The objects are built in
 * `src/lib/bridge/apiSurface.ts`; keep both in step.
 */
import type { DdsPixels } from '@/lib/aircraftModel/dds';
import type { AirportScene } from '@/lib/airportBuildings/loadAirportScene';
import type {
  AnalyticsConsentState,
  AnalyticsEventName,
  AnalyticsEventProps,
} from '@/lib/analytics/events';
import type { AssistantCommand, AssistantToolOutcome } from '@/lib/assistant/tools';
import type { AssistantAccessStatus, AssistantConnectResult } from '@/lib/assistant/types';
import type {
  AutoRouteRequest,
  AutoRouteResult,
  NatFeed,
  PlanDraft,
  PlanExportArgs,
  PlanExportResult,
  RouteResolveResult,
} from '@/lib/flightplan/builder/types';
import type { AppAction } from '@/lib/nativeShell/appUrl';
import type { RemoteAccessStatus } from '@/lib/remote/types';
import type { StartupFailureReport } from '@/lib/startup/startupFallback';
import type { FlightInit } from '@/lib/xplaneServices/client/generated/xplaneApi';
import type { Airport, DataLoadStatus } from '@/lib/xplaneServices/dataService/XPlaneDataManager';
import type { NavDataSources } from '@/lib/xplaneServices/dataService/cycleInfo';
import type {
  FaaAirportCharts,
  FaaChartSettings,
} from '@/lib/xplaneServices/dataService/navdata/faaChartIndexLoader';
import type { FaaChartPdfResult } from '@/lib/xplaneServices/dataService/navdata/faaChartPdf';
import type {
  XPLogReadResult,
  openXPlaneLogExternally as openXPlaneLogExternallyFn,
} from '@/lib/xplaneServices/log/ipc';
import type { Aircraft, WeatherPreset } from '@/types/aircraft';
import type { CliFlags } from '@/types/cli';
import type {
  AircraftHint,
  FlightDetail,
  FlightRecorderEvent,
  FlightSummary,
  LiveRecorderState,
} from '@/types/flightRecorder';
import type {
  ApiResponse,
  BrowseResult,
  NavDBStatus,
  NavLoadResult,
  NavSearchResult,
  PathSetResult,
  PathValidation,
} from '@/types/ipc';
import type { IvaoData } from '@/types/ivao';
import type { ResolvedAirportProcedures } from '@/types/navigation';
import type {
  ATCController,
  AirportMetadata,
  Airspace,
  HoldingPattern,
  Navaid,
  Waypoint,
} from '@/types/navigation';
import type { AirwaySegmentWithCoords } from '@/types/navigation';
import type { ThirdPartyNotices } from '@/types/notices';
import type { TrafficSnapshot } from '@/types/traffic';
import type { UpdateStatus } from '@/types/update';
import type { VatsimData } from '@/types/vatsim';
import type { VatsimSectorCacheState, VatsimSectorQueryResult } from '@/types/vatsimSectors';
import type { LoadingProgress, PlaneState, XPlaneAPIResult } from '@/types/xplane';

type XPLogOpenResult = Awaited<ReturnType<typeof openXPlaneLogExternallyFn>>;

/** What every profile and preferences-set call answers. */
type ProfileAnswer<T> =
  | { ok: true; value: T }
  | { ok: false; error: import('@/lib/addonManager/profiles/types').ProfileError };

declare global {
  interface XPlaneInstallation {
    id: string;
    name: string;
    path: string;
  }

  interface Window {
    analyticsAPI: {
      getConsent: () => Promise<AnalyticsConsentState>;
      setConsent: (granted: boolean) => Promise<boolean>;
      track: <E extends AnalyticsEventName>(event: E, properties: AnalyticsEventProps<E>) => void;
    };
    appAPI: {
      platform: NodeJS.Platform;
      /** True when the UI runs in a browser on another device. */
      isRemoteClient: boolean;
      isSetupComplete: () => Promise<boolean>;
      getVersion: () => Promise<string>;
      getThirdPartyNotices: () => Promise<ThirdPartyNotices>;
      getUpdateStatus: () => Promise<UpdateStatus>;
      /** Asks the updater (Windows) and the download host for the newest version. */
      checkForUpdates: () => Promise<UpdateStatus>;
      /** Restarts into a downloaded update; false when none is ready. */
      installUpdate: () => Promise<boolean>;
      /** Opt in or out of beta updates; the update status reports the result. */
      setBetaUpdates: (enabled: boolean) => void;
      onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void;
      /** Opens the detached flight strip window, or closes it when open. */
      openFlightStripWindow: () => Promise<void>;
      /** Opens the detached flight strip window; nothing when it is already open. */
      showFlightStripWindow: () => Promise<void>;
      isFlightStripWindowOpen: () => Promise<boolean>;
      onFlightStripWindowOpen: (callback: (open: boolean) => void) => () => void;
      /** Main window only: the strip window settings, applied live and to the next window. */
      setFlightStripWindowOptions: (
        options: import('@/lib/flightStrip/windowOptions').FlightStripWindowOptions
      ) => void;
      getFlightStripWindowOptions: () => Promise<
        import('@/lib/flightStrip/windowOptions').FlightStripWindowOptions
      >;
      onFlightStripWindowOptions: (
        callback: (
          options: import('@/lib/flightStrip/windowOptions').FlightStripWindowOptions
        ) => void
      ) => () => void;
      /** Main window only: the planned taxi routes, which the strip window follows. */
      setFlightStripGuidance: (
        routes: import('@/lib/taxiGuidance/windowRoutes').GuidanceRoutes
      ) => void;
      getFlightStripGuidance: () => Promise<
        import('@/lib/taxiGuidance/windowRoutes').GuidanceRoutes
      >;
      onFlightStripGuidance: (
        callback: (routes: import('@/lib/taxiGuidance/windowRoutes').GuidanceRoutes) => void
      ) => () => void;
      /**
       * Strip window only: where the strip's buttons are in the window (one area at each
       * end), so main can let a locked window take clicks while the cursor is on them.
       */
      setFlightStripGrip: (
        grips: import('@/lib/flightStrip/windowOptions').FlightStripGripRect[]
      ) => void;
      /** Strip window only: asks the main window to flip the lock setting. */
      toggleFlightStripLock: () => void;
      /** Strip window only: the pilot is dragging the strip, so main moves the window with the cursor. */
      dragFlightStrip: (phase: import('@/lib/flightStrip/windowDrag').StripDragPhase) => void;
      /** Strip window only: the strip's natural size, so main keeps the window the same shape. */
      setFlightStripContentSize: (size: { width: number; height: number }) => void;
      getCliFlags: () => Promise<CliFlags>;
      getProcessMemory: () => Promise<{ rss: number; heapUsed: number; heapTotal: number }>;
      startLoading: () => Promise<{ success: boolean; status?: DataLoadStatus; error?: string }>;
      getLoadingStatus: () => Promise<{ xplanePath: string | null; status: DataLoadStatus }>;
      clearCache: () => Promise<{ success: boolean }>;
      onLoadingProgress: (callback: (progress: LoadingProgress) => void) => () => void;
      log: {
        error: (message: string, ...args: unknown[]) => void;
        warn: (message: string, ...args: unknown[]) => void;
        info: (message: string, ...args: unknown[]) => void;
      };
      getLogPath: () => Promise<string>;
      /** A start that failed or hung, for the log and Sentry. Optional: older desktops lack it. */
      reportStartupFailure?: (report: StartupFailureReport) => Promise<void>;
      openLogFile: () => Promise<void>;
      openLogFolder: () => Promise<void>;
      getConfigPath: () => Promise<string>;
      openConfigFolder: () => Promise<void>;
      openPath: (path: string) => Promise<void>;
      clipboardWrite: (text: string) => Promise<void>;
      clipboardWriteImage: (dataUrl: string) => Promise<boolean>;
      openExternal: (url: string) => Promise<{ success: boolean; error?: string }>;
      /** The one-time notice that the app is for flight simulation only. */
      getSimulationNotice: () => Promise<{ shouldShow: boolean }>;
      acknowledgeSimulationNotice: () => Promise<boolean>;
      getSendCrashReports: () => Promise<boolean>;
      getCrashReportId: () => Promise<string | null>;
      setSendCrashReports: (enabled: boolean) => Promise<boolean>;
      getXPlaneVersion: () => Promise<{
        raw: string;
        major: number;
        minor: number;
        patch: number;
        channel: 'release' | 'beta' | 'ec' | 'unknown';
        channelBuild: number;
        commit: string;
        isSteam: boolean;
      } | null>;
      setZoomFactor: (factor: number) => void;
      getZoomFactor: () => number;
      getFilePathForDrop: (file: File) => string;
      resyncCustomAirports: () => Promise<{ synced: boolean; count: number; diff: number }>;
      onAirportsUpdated: (callback: () => void) => () => void;
      onFocusSearch: (callback: () => void) => () => void;
      /** A menu item or accelerator the renderer carries out. */
      onMenuCommand: (
        callback: (command: import('@/lib/nativeShell/appMenu').MenuCommand) => void
      ) => () => void;
      /** Closes this window; on macOS that hides it when the setting says so. */
      closeWindow: () => Promise<void>;
      /** The native menu as data, for the title-bar menu and the shortcuts dialog. */
      getAppMenu: () => Promise<import('@/lib/nativeShell/menuSerialization').AppMenuNode[]>;
      clickMenuItem: (id: string) => Promise<void>;
      onOpenSettings: (callback: (tab: 'about' | null) => void) => () => void;
      setNativeLabels: (labels: import('@/lib/nativeShell/labels').NativeLabels) => void;
      /** Which Map menu switches show a tick. */
      setMenuChecks: (checks: import('@/lib/nativeShell/appMenu').MenuChecks) => void;
      /** Feeds the dock menu and jump list of recent airports. */
      noteAirportOpened: (icao: string, name: string) => void;
      /** Window behaviour from Settings; main applies it. */
      setDesktopPrefs: (prefs: import('@/lib/nativeShell/desktopPrefs').DesktopPrefs) => void;
      /** What to show on the pilot's Discord profile; main keeps the connection. */
      setDiscordPresence: (
        request: import('@/lib/discordPresence/activity').PresenceRequest
      ) => void;
      /** Bounce the Dock icon or flash the taskbar if the window is in the background. */
      requestAttention: () => void;
      getWindowState: () => Promise<{ focused: boolean; fullScreen: boolean }>;
      /** The window gained or lost focus; the title bar dims like a native one. */
      onWindowFocus: (callback: (focused: boolean) => void) => () => void;
      onFullScreen: (callback: (fullScreen: boolean) => void) => () => void;
      /** Zoom, minimise or nothing, per the macOS preference; maximise elsewhere. */
      titleBarDoubleClick: () => Promise<void>;
      /** Actions from xdispatch:// links while the app is running. */
      onAppAction: (callback: (action: AppAction) => void) => () => void;
      /** Links that arrived before the renderer listened; marks it as listening. */
      takePendingActions: () => Promise<AppAction[]>;
      pickDirectory: (opts?: { title?: string; defaultPath?: string }) => Promise<string | null>;
    };
    airportAPI: {
      getAirports: () => Promise<Airport[]>;
      getDistinctCountries: () => Promise<string[]>;
      /** `data` is the airport's apt.dat text; `icao` the code the app shows for it. */
      getAirportData: (
        icao: string
      ) => Promise<{ data: string; sourceFile: string; icao: string } | null>;
      getBuildingScene: (
        icao: string,
        latitude: number,
        longitude: number
      ) => Promise<AirportScene | null>;
      getGround: (
        icao: string,
        latitude: number,
        longitude: number
      ) => Promise<import('@/lib/airportGround/loadAirportGround').AirportGround | null>;
      getSurfaceTexture: (name: string) => Promise<DdsPixels | null>;
      matchTrafficModels: (
        wanted: readonly import('@/lib/trafficModels/types').WantedModel[]
      ) => Promise<(import('@/lib/trafficModels/matchModel').ModelMatch | null)[]>;
      getTrafficModel: (
        key: string
      ) => Promise<import('@/lib/trafficModels/types').TrafficModel | null>;
      fetchMetar: (icao: string) => Promise<ApiResponse>;
      fetchTaf: (icao: string) => Promise<ApiResponse>;
      fetchGatewayReleases: () => Promise<ApiResponse>;
      fetchGatewayReleasePacks: (version: string) => Promise<ApiResponse>;
      fetchGatewayAirport: (icao: string) => Promise<ApiResponse>;
      fetchGatewayScenery: (sceneryId: number) => Promise<ApiResponse>;
      fetchVatsimData: () => Promise<{ data: VatsimData | null; error: string | null }>;
      fetchVatsimMetar: (icao: string) => Promise<ApiResponse>;
      fetchVatsimMetarsAll: () => Promise<ApiResponse>;
      fetchIvaoData: () => Promise<{ data: IvaoData | null; error: string | null }>;
    };
    vatsimSectorAPI: {
      getData: () => Promise<VatsimSectorQueryResult>;
      getStatus: () => Promise<VatsimSectorCacheState>;
      refresh: () => Promise<VatsimSectorQueryResult>;
      clearCache: () => Promise<{ success: boolean }>;
      onUpdated: (callback: () => void) => () => void;
    };
    xplaneAPI: {
      getPath: () => Promise<string | null>;
      setPath: (path: string) => Promise<PathSetResult>;
      changePath: (path: string) => Promise<PathSetResult>;
      validatePath: (path: string) => Promise<PathValidation>;
      detectInstallations: () => Promise<string[]>;
      browseForPath: () => Promise<BrowseResult | null>;
      getInstallations: () => Promise<XPlaneInstallation[]>;
      getActiveInstallation: () => Promise<XPlaneInstallation | null>;
      addInstallation: (
        name: string,
        path: string
      ) => Promise<{ success: boolean; installation?: XPlaneInstallation; errors?: string[] }>;
      removeInstallation: (id: string) => Promise<boolean>;
      renameInstallation: (id: string, name: string) => Promise<boolean>;
      switchInstallation: (id: string) => Promise<boolean>;
      writeTaxiRoute: (
        json: string
      ) => Promise<{ success: boolean; path?: string; error?: string }>;
    };
    navAPI: {
      loadDatabase: (xplanePath?: string) => Promise<NavLoadResult>;
      getStatus: () => Promise<NavDBStatus>;
      getVORsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getNDBsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getDMEsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getILSInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getWaypointsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Waypoint[]>;
      getAirspacesNearPoint: (lat: number, lon: number, radiusNm: number) => Promise<Airspace[]>;
      getAllAirspaces: () => Promise<Airspace[]>;
      getAirwaySegments: (airwayName: string) => Promise<AirwaySegmentWithCoords[]>;
      // New ILS/approach component queries
      getGlideSlopesInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getMarkersInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getILSComponentsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getApproachAidsInRadius: (lat: number, lon: number, radiusNm: number) => Promise<Navaid[]>;
      getApproachNavaidsByAirport: (airportIcao: string) => Promise<Navaid[]>;
      getApproachNavaidsByRunway: (airportIcao: string, runway: string) => Promise<Navaid[]>;
      // Search and procedures
      searchNavaids: (query: string, limit?: number) => Promise<NavSearchResult[]>;
      getAirportProcedures: (icao: string) => Promise<ResolvedAirportProcedures | null>;
      // New data queries
      getDataSources: () => Promise<NavDataSources | null>;
      /** US procedure labels: where the FAA chart list comes from and the download switch. */
      getFaaChartStatus: () => Promise<FaaChartSettings>;
      /** A US airport's charts with their PDF links; null when the FAA lists none. */
      getFaaCharts: (icao: string) => Promise<FaaAirportCharts | null>;
      /** One chart's PDF as base64, kept on disk for the cycle after the first download. */
      getFaaChartPdf: (url: string) => Promise<FaaChartPdfResult>;
      setFaaChartDownload: (enabled: boolean) => Promise<FaaChartSettings>;
      downloadFaaCharts: () => Promise<FaaChartSettings>;
      onFaaChartsUpdated: (callback: () => void) => () => void;
      getATCByFacility: (facilityId: string) => Promise<ATCController | null>;
      getAllATCControllers: () => Promise<ATCController[]>;
      getATCForAirport: (icao: string, lat: number, lon: number) => Promise<ATCController[]>;
      getHoldingPatterns: (fixId: string) => Promise<HoldingPattern[]>;
      getAirportMetadata: (icao: string) => Promise<AirportMetadata | null>;
      getTransitionAltitude: (icao: string) => Promise<number | null>;
      // Bulk data retrieval for map layers (with coordinates resolved)
      getAllHoldingPatterns: () => Promise<
        (HoldingPattern & { latitude: number; longitude: number })[]
      >;
      // Bounds-based queries (SQLite direct - more efficient)
      getNavaidsInBounds: (
        minLat: number,
        maxLat: number,
        minLon: number,
        maxLon: number,
        types?: string[],
        limit?: number
      ) => Promise<Navaid[]>;
      getWaypointsInBounds: (
        minLat: number,
        maxLat: number,
        minLon: number,
        maxLon: number,
        limit?: number
      ) => Promise<Waypoint[]>;
      resolveWaypointCoords: (
        waypointId: string,
        region?: string,
        airportLat?: number,
        airportLon?: number
      ) => Promise<{ latitude: number; longitude: number } | null>;
      resolveNavaidCoords: (
        navaidId: string,
        region?: string,
        airportLat?: number,
        airportLon?: number
      ) => Promise<{ latitude: number; longitude: number; type: string } | null>;
    };
    launcherAPI: {
      scanAircraft: () => Promise<{ success: boolean; aircraft: Aircraft[]; error?: string }>;
      getAircraft: () => Promise<Aircraft[]>;
      getWeatherPresets: () => Promise<WeatherPreset[]>;
      launch: (
        payload: FlightInit,
        extraArgs?: string[],
        env?: import('@/lib/xplaneServices/launch/launchEnv').LaunchEnvVar[]
      ) => Promise<
        import('@/lib/xplaneServices/launch').LaunchResult & {
          airportSource: import('@/lib/xplaneServices/dataService/types').AirportSource;
        }
      >;
      getAircraftImage: (imagePath: string) => Promise<string | null>;
      /**
       * The aircraft's exterior for the 3D preview; null when it has no 3D objects to show.
       * `fullTextures` keeps its textures up to 4096 pixels instead of 2048. `interior` gives the
       * cockpit and cabin instead, placed as the exterior is.
       */
      getAircraftModel: (
        acfPath: string,
        liveryName: string,
        fullTextures: boolean,
        interior?: boolean
      ) => Promise<import('@/types/aircraftModel').AircraftModel | null>;
      /**
       * Another livery's textures for a model read with `fromLivery`: those either livery
       * paints, among `stems` (the model's texture keys). Null when the aircraft cannot be read.
       */
      getLiveryPaint: (
        acfPath: string,
        fromLivery: string,
        toLivery: string,
        fullTextures: boolean,
        stems: string[]
      ) => Promise<import('@/types/aircraftModel').LiveryPaint | null>;
      getHangarScene: () => Promise<import('@/types/aircraftModel').HangarScene | null>;
      getApronScenery: (
        belt: string
      ) => Promise<import('@/types/aircraftModel').AircraftModel | null>;
      /** A piece of an array a 3D model reply left behind (see `bridge/largeReply`). */
      takeReplyChunk: (id: string, start: number, length: number) => Promise<Uint8Array | null>;
    };
    flightPlanAPI: {
      /** The plan every device shows; null until a renderer has pushed one. */
      getShared: () => Promise<import('@/lib/flightplan/sharedPlan').SharedPlanDoc | null>;
      setShared: (doc: import('@/lib/flightplan/sharedPlan').SharedPlanDoc) => void;
      onSharedChanged: (
        callback: (doc: import('@/lib/flightplan/sharedPlan').SharedPlanDoc) => void
      ) => () => void;
      openFile: () => Promise<{ content: string; fileName: string } | null>;
      /** Picks an aircraft performance file (.lnmperf, 1 MB cap); null when cancelled. */
      fetchWindsAloft: (points: { latitude: number; longitude: number }[]) => Promise<ApiResponse>;
      openPerformanceFile: () => Promise<
        | { content: string; fileName: string; error: null }
        | { content: null; fileName: string | null; error: 'too_large' | 'read_failed' }
        | null
      >;
      /** Saves a performance file where the pilot picks; the path, or null when cancelled. */
      savePerformanceFile: (args: { fileName: string; content: string }) => Promise<string | null>;
      /** Reads a .fms the OS handed to main (double-click, Open With); other paths are refused. */
      readFile: (
        path: string
      ) => Promise<
        | { content: string; fileName: string; error: null }
        | { content: null; fileName: null; error: string }
      >;
      /** Downloads a plan the user agreed to from a link; https only, 1 MB cap. */
      fetchRemote: (
        url: string
      ) => Promise<
        | { content: string; fileName: string; error: null }
        | { content: null; fileName: null; error: string }
      >;
      enrich: (
        fmsData: import('@/types/fms').FMSFlightPlan
      ) => Promise<import('@/types/fms').EnrichedFlightPlan | null>;
      resolveRoute: (draft: PlanDraft) => Promise<RouteResolveResult | null>;
      autoRoute: (request: AutoRouteRequest) => Promise<AutoRouteResult | null>;
      /** The North Atlantic track messages with their geometry and the download state. */
      oceanicTracks: () => Promise<NatFeed>;
      /** Writes one plan file where its add-on reads it. */
      exportPlan: (args: PlanExportArgs) => Promise<PlanExportResult>;
    };
    simbriefAPI: {
      fetchLatest: (pilotId: string) => Promise<import('@/types/simbrief').SimBriefFetchResult>;
      downloadFmsFile: (args: {
        url: string;
        targetDir: string;
        filename: string;
      }) => Promise<{ success: true; path: string } | { success: false; error: string }>;
      /** Generates an OFP on the signed-in pilot's SimBrief account. One call per click. */
      generate: (
        request: import('@/lib/simbrief/generate').GenerateOfpRequest
      ) => Promise<import('@/types/simbrief').SimBriefFetchResult>;
      /** The signed-in pilot's latest OFP, without a Pilot ID. */
      fetchLatestSignedIn: () => Promise<import('@/types/simbrief').SimBriefFetchResult>;
      /** SimBrief's aircraft types with their shared airframes; empty when it cannot be read. */
      getAircraft: () => Promise<import('@/lib/simbrief/aircraft').SimbriefAircraft[]>;
      /** The signed-in pilot's saved airframes; empty when signed out. */
      getUserAirframes: () => Promise<import('@/lib/simbrief/aircraft').SimbriefAirframe[]>;
      /** The signed-in pilot's recent flight plans, newest first; empty when signed out. */
      getFlightplans: () => Promise<import('@/lib/simbrief/flightList').SimbriefFlightSummary[]>;
      /** One of the signed-in pilot's flight plans in full. */
      fetchFlightplan: (id: string) => Promise<import('@/types/simbrief').SimBriefFetchResult>;
      /** SimBrief's OFP layouts, most used first; empty when the list cannot be read. */
      getLayouts: () => Promise<import('@/lib/simbrief/flightList').SimbriefLayout[]>;
      /** SimBrief's takeoff or landing calculator. One call per click. */
      calculatePerformance: (
        request: import('@/lib/simbrief/performanceCalc').PerformanceRequest
      ) => Promise<import('@/lib/simbrief/performanceCalc').PerformanceResult>;
    };
    navigraphAPI: {
      getStatus: () => Promise<import('@/lib/navigraph/types').NavigraphStatus>;
      startSignIn: () => Promise<import('@/lib/navigraph/types').SignInStart>;
      /** Resolves when the pilot approved or denied, the code ran out, or it was cancelled. */
      completeSignIn: () => Promise<import('@/lib/navigraph/types').SignInResult>;
      cancelSignIn: () => Promise<void>;
      signOut: () => Promise<void>;
      onStatus: (
        callback: (status: import('@/lib/navigraph/types').NavigraphStatus) => void
      ) => () => void;
    };
    // REST + WebSocket (REST goes through IPC to avoid CORS)
    xplaneServiceAPI: {
      isAPIAvailable: () => Promise<boolean>;
      setPort: (port: number) => Promise<void>;
      getCapabilities: () => Promise<{
        api: { versions: string[] };
        'x-plane': { version: string };
      } | null>;
      startFlight: (payload: unknown) => Promise<
        import('@/lib/xplaneServices/client/restClient').StartFlightResult & {
          airportSource: import('@/lib/xplaneServices/dataService/types').AirportSource;
        }
      >;
      getDataref: (name: string) => Promise<number | number[] | null>;
      setDataref: (
        name: string,
        value: number | number[]
      ) => Promise<{ success: boolean; error?: string }>;
      commandExists: (name: string) => Promise<boolean>;
      activateCommand: (
        name: string,
        duration?: number
      ) => Promise<{ success: boolean; error?: string }>;
      startStateStream: () => Promise<XPlaneAPIResult>;
      stopStateStream: () => Promise<XPlaneAPIResult>;
      forceReconnect: () => Promise<XPlaneAPIResult>;
      isStreamConnected: () => Promise<boolean>;
      onStateUpdate: (callback: (state: PlaneState) => void) => () => void;
      onConnectionChange: (callback: (connected: boolean) => void) => () => void;
      onStateClear: (callback: () => void) => () => void;
      setTrafficEnabled: (enabled: boolean) => Promise<XPlaneAPIResult>;
      onTrafficUpdate: (callback: (snapshot: TrafficSnapshot) => void) => () => void;
    };
    addonManagerAPI: {
      gateway: {
        installed: (
          icao: string
        ) => Promise<import('@/lib/addonManager/gateway').GatewayMarker | null>;
        install: (
          icao: string,
          sceneryId: number,
          force: boolean
        ) => Promise<
          | { ok: true; value: { folderName: string } }
          | { ok: false; error: import('@/lib/addonManager/gateway').GatewayError }
        >;
        remove: (
          icao: string
        ) => Promise<
          | { ok: true; value: undefined }
          | { ok: false; error: import('@/lib/addonManager/gateway').GatewayError }
        >;
      };
      scenery: {
        analyze: () => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryEntry[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        sort: (
          overrides?: Record<string, number>
        ) => Promise<
          | { ok: true; value: { backupPath: string } }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        setEnabled: (
          folderNames: string[],
          enabled: boolean
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryEntry[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        saveOrder: (
          folderNames: string[]
        ) => Promise<
          | { ok: true; value: { backupPath: string } }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        toggle: (
          folderName: string
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryEntry }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        deleteScenery: (folderName: string) => Promise<
          | {
              ok: true;
              value: import('@/lib/addonManager/scenery/SceneryManager').SceneryDeleteOutcome;
            }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        move: (
          folderName: string,
          direction: 'up' | 'down'
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryEntry[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        backup: () => Promise<
          | { ok: true; value: string }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        listBackups: () => Promise<{ path: string; timestamp: string }[]>;
        restore: (
          backupPath: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        brokenLinks: () => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').BrokenLink[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        removeBrokenLink: (
          name: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        details: (
          folderName: string
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryDetails }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        deletePlan: (folderName: string) => Promise<
          | {
              ok: true;
              value: import('@/lib/addonManager/scenery/SceneryManager').SceneryDeletePlan;
            }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        rename: (
          folderName: string,
          newName: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
        /** Move a pack to a saved install location, or with null back into Custom Scenery. */
        relocate: (
          folderName: string,
          locationId: string | null
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').SceneryRelocateOutcome }
          | { ok: false; error: import('@/lib/addonManager/core/types').SceneryError }
        >;
      };
      profiles: {
        state: () => Promise<import('@/lib/addonManager/profiles/types').ProfilesState>;
        create: (
          input: import('@/lib/addonManager/profiles/types').ProfileCreateInput
        ) => Promise<ProfileAnswer<import('@/lib/addonManager/profiles/types').AddonProfile>>;
        update: (
          id: string,
          patch: { name?: string; preferenceSetId?: string | null }
        ) => Promise<ProfileAnswer<import('@/lib/addonManager/profiles/types').AddonProfile>>;
        recapture: (
          id: string,
          modules: import('@/lib/addonManager/profiles/types').ProfileModule[]
        ) => Promise<ProfileAnswer<import('@/lib/addonManager/profiles/types').AddonProfile>>;
        remove: (id: string) => Promise<ProfileAnswer<void>>;
        apply: (
          target: string | import('@/lib/addonManager/profiles/types').AddonSetup,
          remember: boolean
        ) => Promise<ProfileAnswer<import('@/lib/addonManager/profiles/types').ApplyOutcome>>;
        restorePrevious: () => Promise<
          ProfileAnswer<import('@/lib/addonManager/profiles/types').ApplyOutcome>
        >;
        forgetPrevious: () => Promise<ProfileAnswer<void>>;
        savePreferences: (
          name: string
        ) => Promise<ProfileAnswer<import('@/lib/addonManager/profiles/types').PreferenceSet>>;
        applyPreferences: (id: string) => Promise<ProfileAnswer<void>>;
        deletePreferences: (id: string) => Promise<ProfileAnswer<void>>;
      };
      browser: {
        scanAircraft: () => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').AircraftInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        toggleAircraft: (
          folderName: string
        ) => Promise<
          | { ok: true; value: boolean }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        deleteAircraft: (
          folderName: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        lockAircraft: (
          folderName: string
        ) => Promise<
          | { ok: true; value: boolean }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        scanPlugins: () => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').PluginInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        togglePlugin: (
          folderName: string
        ) => Promise<
          | { ok: true; value: boolean }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        deletePlugin: (
          folderName: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        lockPlugin: (
          folderName: string
        ) => Promise<
          | { ok: true; value: boolean }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        scanLiveries: (
          aircraftFolder: string
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').LiveryInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        deleteLivery: (
          aircraftFolder: string,
          liveryFolder: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        scanAllLiveries: () => Promise<{
          ok: true;
          value: import('@/lib/addonManager/core/types').AircraftLivery[];
        }>;
        /** Answers with the aircraft's new folder relative to `Aircraft`. */
        renameAircraft: (
          folderName: string,
          newName: string
        ) => Promise<
          | { ok: true; value: string }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        scanLuaScripts: () => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').LuaScriptInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        toggleLuaScript: (
          fileName: string
        ) => Promise<
          | { ok: true; value: boolean }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        deleteLuaScript: (
          fileName: string
        ) => Promise<
          | { ok: true; value: void }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        checkAircraftUpdates: (
          aircraft: import('@/lib/addonManager/core/types').AircraftInfo[]
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').AircraftInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        checkPluginUpdates: (
          plugins: import('@/lib/addonManager/core/types').PluginInfo[]
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/core/types').PluginInfo[] }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
        getAircraftIcon: (iconPath: string) => Promise<string | null>;
      };
      installer: {
        browse: () => Promise<
          { ok: true; value: string[] } | { ok: false; error: { code: string; reason: string } }
        >;
        analyze: (
          filePaths: string[],
          passwords?: Record<string, string>
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/installer/types').DetectedItem[] }
          | { ok: false; error: import('@/lib/addonManager/installer/types').InstallerError }
        >;
        prepareInstall: (
          items: import('@/lib/addonManager/installer/types').DetectedItem[]
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/installer/types').InstallTask[] }
          | { ok: false; error: import('@/lib/addonManager/installer/types').InstallerError }
        >;
        install: (
          tasks: import('@/lib/addonManager/installer/types').InstallTask[]
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/installer/types').InstallResult[] }
          | { ok: false; error: import('@/lib/addonManager/installer/types').InstallerError }
        >;
        locations: {
          list: () => Promise<{
            ok: true;
            value: import('@/lib/addonManager/installer/locations').InstallLocationsState;
          }>;
          /** Opens a folder picker; the new location's id, or null when cancelled. */
          add: () => Promise<
            | { ok: true; value: string | null }
            | { ok: false; error: import('@/lib/addonManager/installer/locations').LocationError }
          >;
          remove: (
            id: string
          ) => Promise<
            | { ok: true; value: null }
            | { ok: false; error: import('@/lib/addonManager/installer/locations').LocationError }
          >;
        };
        onProgress: (
          callback: (progress: import('@/lib/addonManager/installer/types').InstallProgress) => void
        ) => () => void;
      };
      notes: {
        list: () => Promise<{
          ok: true;
          value: import('@/lib/addonManager/notes/note').AddonNotes;
        }>;
        set: (
          module: import('@/lib/addonManager/notes/note').NoteModule,
          folderName: string,
          note: import('@/lib/addonManager/notes/note').AddonNote
        ) => Promise<
          | { ok: true; value: import('@/lib/addonManager/notes/note').AddonNotes }
          | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
        >;
      };
      /** Opens a save dialog; the written file's path, or null when cancelled. */
      exportCsv: (
        kind: import('@/lib/addonManager/notes/note').NoteModule,
        rows: (string | number | boolean)[][]
      ) => Promise<
        | { ok: true; value: string | null }
        | { ok: false; error: import('@/lib/addonManager/core/types').BrowserError }
      >;
    };
    debugAPI: {
      dbTables: () => Promise<
        Array<{
          name: string;
          rowCount: number;
          columns: Array<{ name: string; type: string }>;
        }>
      >;
      dbQuery: (
        table: string,
        limit: number,
        offset: number
      ) => Promise<{ columns: string[]; rows: unknown[][] }>;
      dbExec: (sql: string) => Promise<{ columns: string[]; rows: unknown[][]; error?: string }>;
    };
    companionAppsAPI: {
      launch: (input: {
        exePath: string;
        args?: string;
        cwd?: string;
      }) => Promise<import('@/lib/companionApps/spawn').SpawnResult>;
      pathStatus: (
        exePath: string
      ) => Promise<import('@/lib/companionApps/spawn').CompanionAppPathStatus>;
      browseForExe: (currentExePath?: string) => Promise<string | null>;
    };
    versions: { node: () => string; chrome: () => string; electron: () => string };
    remoteAccessAPI: {
      getStatus: () => Promise<RemoteAccessStatus>;
      setEnabled: (enabled: boolean) => Promise<RemoteAccessStatus>;
      resetToken: () => Promise<RemoteAccessStatus>;
      setPort: (port: number) => Promise<RemoteAccessStatus>;
      disconnectAll: () => Promise<RemoteAccessStatus>;
      onStatusChanged: (callback: (status: RemoteAccessStatus) => void) => () => void;
    };
    assistantAPI: {
      getStatus: () => Promise<AssistantAccessStatus>;
      setEnabled: (enabled: boolean) => Promise<AssistantAccessStatus>;
      resetToken: () => Promise<AssistantAccessStatus>;
      openConfigFolder: (clientId: string) => Promise<boolean>;
      connectApp: (clientId: string) => Promise<AssistantConnectResult>;
      onStatusChanged: (callback: (status: AssistantAccessStatus) => void) => () => void;
      onCommand: (
        callback: (request: { id: number; command: AssistantCommand }) => void
      ) => () => void;
      sendResult: (id: number, outcome: AssistantToolOutcome) => Promise<void>;
    };
    xpLogAPI: {
      read: () => Promise<XPLogReadResult>;
      openExternal: () => Promise<XPLogOpenResult>;
    };
    flightsAPI: {
      list: () => Promise<FlightSummary[]>;
      get: (id: string) => Promise<FlightDetail | null>;
      delete: (id: string) => Promise<void>;
      clear: () => Promise<void>;
      /** Every achievement with the levels held; also writes down any level newly reached. */
      achievements: () => Promise<import('@/types/achievements').AchievementsSnapshot>;
      liveState: () => Promise<LiveRecorderState>;
      setAircraftHint: (hint: AircraftHint | null) => Promise<void>;
      setEnabled: (enabled: boolean) => Promise<void>;
      /** The cruise altitude of the flight plan on the map, feet; null when none is loaded. */
      setPlanCruiseAltitude: (feet: number | null) => Promise<void>;
      openFolder: () => Promise<string>;
      update: (
        id: string,
        input: import('@/lib/flightRecorder/flightEdit').FlightEditInput
      ) => Promise<FlightSummary | null>;
      create: (
        input: import('@/lib/flightRecorder/flightEdit').FlightEditInput
      ) => Promise<FlightSummary>;
      exportCsv: () => Promise<import('@/lib/flightRecorder/ipc').LogbookExportResult | null>;
      importCsv: () => Promise<import('@/lib/flightRecorder/ipc').LogbookImportResult | null>;
      onEvent: (callback: (event: FlightRecorderEvent) => void) => () => void;
    };
  }
}
