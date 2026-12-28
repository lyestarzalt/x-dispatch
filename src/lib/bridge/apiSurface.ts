/**
 * The window.*API surface shared by the Electron preload and the browser bridge.
 *
 * Both build the same objects from a transport; the channel names live only here,
 * so the desktop and a tablet cannot drift apart.
 */
import type { AssistantCommand, AssistantToolOutcome } from '@/lib/assistant/tools';
import type { AssistantAccessStatus } from '@/lib/assistant/types';
import type { PresenceRequest } from '@/lib/discordPresence/activity';
import type { FlightEditInput } from '@/lib/flightRecorder/flightEdit';
import type { StripDragPhase } from '@/lib/flightStrip/windowDrag';
import type {
  FlightStripGripRect,
  FlightStripWindowOptions,
} from '@/lib/flightStrip/windowOptions';
import type { AutoRouteRequest, PlanDraft, PlanExportArgs } from '@/lib/flightplan/builder/types';
import type { SharedPlanDoc } from '@/lib/flightplan/sharedPlan';
import type { MenuChecks, MenuCommand } from '@/lib/nativeShell/appMenu';
import type { AppAction } from '@/lib/nativeShell/appUrl';
import type { DesktopPrefs } from '@/lib/nativeShell/desktopPrefs';
import type { NativeLabels } from '@/lib/nativeShell/labels';
import type { AppMenuNode } from '@/lib/nativeShell/menuSerialization';
import type { NavigraphStatus } from '@/lib/navigraph/types';
import type { RemoteAccessStatus } from '@/lib/remote/types';
import type { GenerateOfpRequest } from '@/lib/simbrief/generate';
import type { PerformanceRequest } from '@/lib/simbrief/performanceCalc';
import type { StartupFailureReport } from '@/lib/startup/startupFallback';
import type { GuidanceRoutes } from '@/lib/taxiGuidance/windowRoutes';
import type { FlightInit } from '@/lib/xplaneServices/client/generated/xplaneApi';
import type { LaunchEnvVar } from '@/lib/xplaneServices/launch/launchEnv';
import type {
  XPLogReadResult,
  openXPlaneLogExternally as openXPlaneLogExternallyFn,
} from '@/lib/xplaneServices/log/ipc';
// Import types from canonical sources
import type { AircraftHint, FlightRecorderEvent } from '@/types/flightRecorder';
import type { TrafficSnapshot } from '@/types/traffic';
import type { NauticalMiles } from '@/types/units';
import type { UpdateStatus } from '@/types/update';
import type { LoadingProgress, PlaneState } from '@/types/xplane';

type XPLogOpenResult = Awaited<ReturnType<typeof openXPlaneLogExternallyFn>>;

export interface BridgeTransport {
  invoke: (channel: string, ...args: unknown[]) => Promise<any>;
  send: (channel: string, ...args: unknown[]) => void;
  /** Subscribe to a push from main. Returns the unsubscribe function. */
  on: <T>(channel: string, listener: (payload: T) => void) => () => void;
}

/** Members that are not IPC: supplied by the preload or by the browser bridge. */
export interface BridgeExtras {
  platform: NodeJS.Platform;
  isRemoteClient: boolean;
  setZoomFactor: (factor: number) => void;
  getZoomFactor: () => number;
  getFilePathForDrop: (file: File) => string;
  versions: { node: () => string; chrome: () => string; electron: () => string };
}

export type BridgeApis = Pick<
  Window,
  | 'airportAPI'
  | 'vatsimSectorAPI'
  | 'versions'
  | 'appAPI'
  | 'xplaneAPI'
  | 'navAPI'
  | 'launcherAPI'
  | 'flightPlanAPI'
  | 'simbriefAPI'
  | 'navigraphAPI'
  | 'xplaneServiceAPI'
  | 'addonManagerAPI'
  | 'debugAPI'
  | 'analyticsAPI'
  | 'companionAppsAPI'
  | 'flightsAPI'
  | 'xpLogAPI'
  | 'remoteAccessAPI'
  | 'assistantAPI'
>;

export function buildBridgeApis(t: BridgeTransport, x: BridgeExtras): BridgeApis {
  return {
    versions: x.versions,
    airportAPI: {
      getAirports: () => t.invoke('get-airports'),
      getDistinctCountries: () => t.invoke('data:getDistinctCountries'),
      getAirportData: (icao: string) => t.invoke('get-airport-data', icao),
      getBuildings: (icao: string, latitude: number, longitude: number) =>
        t.invoke('airport:getBuildings', icao, latitude, longitude),
      getBuildingScene: (icao: string, latitude: number, longitude: number) =>
        t.invoke('airport:getBuildingScene', icao, latitude, longitude),
      getGround: (icao: string, latitude: number, longitude: number) =>
        t.invoke('airport:getGround', icao, latitude, longitude),
      getSurfaceTexture: (name: string) => t.invoke('airport:getSurfaceTexture', name),
      matchTrafficModels: (wanted: readonly (readonly [string, string | null])[]) =>
        t.invoke('traffic:matchModels', wanted),
      getTrafficModel: (key: string) => t.invoke('traffic:getModel', key),
      fetchMetar: (icao: string) => t.invoke('fetch-metar', icao),
      fetchTaf: (icao: string) => t.invoke('fetch-taf', icao),
      fetchGatewayReleases: () => t.invoke('fetch-gateway-releases'),
      fetchGatewayReleasePacks: (version: string) =>
        t.invoke('fetch-gateway-release-packs', version),
      fetchGatewayAirport: (icao: string) => t.invoke('fetch-gateway-airport', icao),
      fetchGatewayScenery: (sceneryId: number) => t.invoke('fetch-gateway-scenery', sceneryId),
      fetchVatsimData: () => t.invoke('fetch-vatsim-data'),
      fetchVatsimMetar: (icao: string) => t.invoke('fetch-vatsim-metar', icao),
      fetchVatsimMetarsAll: () => t.invoke('fetch-vatsim-metars-all'),
      fetchIvaoData: () => t.invoke('fetch-ivao-data'),
    },

    vatsimSectorAPI: {
      getData: () => t.invoke('vatsim-sectors:getData'),
      getStatus: () => t.invoke('vatsim-sectors:getStatus'),
      refresh: () => t.invoke('vatsim-sectors:refresh'),
      clearCache: () => t.invoke('vatsim-sectors:clearCache'),
      onUpdated: (callback: () => void) => t.on('vatsim-sectors:updated', callback),
    },

    appAPI: {
      platform: x.platform,
      isRemoteClient: x.isRemoteClient,
      isSetupComplete: () => t.invoke('app:isSetupComplete'),
      getVersion: () => t.invoke('app:getVersion'),
      getThirdPartyNotices: () => t.invoke('app:getThirdPartyNotices'),
      getUpdateStatus: () => t.invoke('app:getUpdateStatus'),
      checkForUpdates: () => t.invoke('app:checkForUpdates'),
      installUpdate: () => t.invoke('app:installUpdate'),
      setBetaUpdates: (enabled: boolean) => t.send('app:setBetaUpdates', enabled),
      openFlightStripWindow: () => t.invoke('app:openFlightStripWindow'),
      showFlightStripWindow: () => t.invoke('app:showFlightStripWindow'),
      isFlightStripWindowOpen: () => t.invoke('app:isFlightStripWindowOpen'),
      onFlightStripWindowOpen: (callback: (open: boolean) => void) =>
        t.on('app:flightStripWindowOpen', callback),
      setFlightStripWindowOptions: (options: FlightStripWindowOptions) =>
        t.send('app:setFlightStripWindowOptions', options),
      getFlightStripWindowOptions: () => t.invoke('app:getFlightStripWindowOptions'),
      onFlightStripWindowOptions: (callback: (options: FlightStripWindowOptions) => void) =>
        t.on('app:flightStripWindowOptions', callback),
      setFlightStripGuidance: (routes: GuidanceRoutes) =>
        t.send('app:setFlightStripGuidance', routes),
      getFlightStripGuidance: () => t.invoke('app:getFlightStripGuidance'),
      onFlightStripGuidance: (callback: (routes: GuidanceRoutes) => void) =>
        t.on('app:flightStripGuidance', callback),
      setFlightStripGrip: (grips: FlightStripGripRect[]) => t.send('app:setFlightStripGrip', grips),
      toggleFlightStripLock: () => t.send('app:toggleFlightStripLock'),
      dragFlightStrip: (phase: StripDragPhase) => t.send('app:dragFlightStrip', phase),
      setFlightStripContentSize: (size: { width: number; height: number }) =>
        t.send('app:setFlightStripContentSize', size),
      onUpdateStatus: (callback: (status: UpdateStatus) => void) =>
        t.on('app:updateStatus', callback),
      getCliFlags: () => t.invoke('app:getCliFlags'),
      getProcessMemory: () =>
        t.invoke('app:getProcessMemory') as Promise<{
          rss: number;
          heapUsed: number;
          heapTotal: number;
        }>,
      startLoading: () => t.invoke('app:startLoading'),
      getLoadingStatus: () => t.invoke('app:getLoadingStatus'),
      clearCache: () => t.invoke('app:clearCache'),
      onLoadingProgress: (callback: (progress: LoadingProgress) => void) =>
        t.on('loading-progress', callback),
      log: {
        error: (message: string, ...args: unknown[]) => t.send('log:error', message, args),
        warn: (message: string, ...args: unknown[]) => t.send('log:warn', message, args),
        info: (message: string, ...args: unknown[]) => t.send('log:info', message, args),
      },
      getLogPath: () => t.invoke('app:getLogPath'),
      reportStartupFailure: (report: StartupFailureReport) =>
        t.invoke('app:reportStartupFailure', report),
      openLogFile: () => t.invoke('app:openLogFile'),
      openLogFolder: () => t.invoke('app:openLogFolder'),
      getConfigPath: () => t.invoke('app:getConfigPath'),
      openConfigFolder: () => t.invoke('app:openConfigFolder'),
      openPath: (path: string) => t.invoke('app:openPath', path),
      clipboardWrite: (text: string) => t.invoke('app:clipboardWrite', text),
      clipboardWriteImage: (dataUrl: string) => t.invoke('app:clipboardWriteImage', dataUrl),
      openExternal: (url: string) => t.invoke('app:openExternal', url),
      getSimulationNotice: () => t.invoke('app:getSimulationNotice'),
      acknowledgeSimulationNotice: () => t.invoke('app:acknowledgeSimulationNotice'),
      getSendCrashReports: () => t.invoke('app:getSendCrashReports'),
      getCrashReportId: () => t.invoke('app:getCrashReportId'),
      setSendCrashReports: (enabled: boolean) => t.invoke('app:setSendCrashReports', enabled),
      getXPlaneVersion: () => t.invoke('app:getXPlaneVersion'),
      setZoomFactor: x.setZoomFactor,
      getZoomFactor: x.getZoomFactor,
      getFilePathForDrop: x.getFilePathForDrop,
      onFocusSearch: (callback: () => void) => t.on('focus-search', callback),
      onMenuCommand: (callback: (command: MenuCommand) => void) =>
        t.on('app:menuCommand', callback),
      closeWindow: () => t.invoke('app:closeWindow'),
      getAppMenu: () => t.invoke('app:getAppMenu') as Promise<AppMenuNode[]>,
      clickMenuItem: (id: string) => t.invoke('app:clickMenuItem', id),
      onOpenSettings: (callback: (tab: 'about' | null) => void) =>
        t.on('app:openSettings', callback),
      setNativeLabels: (labels: NativeLabels) => t.send('app:setNativeLabels', labels),
      setMenuChecks: (checks: MenuChecks) => t.send('app:setMenuChecks', checks),
      noteAirportOpened: (icao: string, name: string) => t.send('app:airportOpened', icao, name),
      setDesktopPrefs: (prefs: DesktopPrefs) => t.send('app:setDesktopPrefs', prefs),
      setDiscordPresence: (request: PresenceRequest) => t.send('app:setDiscordPresence', request),
      requestAttention: () => t.send('app:requestAttention'),
      getWindowState: () =>
        t.invoke('app:getWindowState') as Promise<{ focused: boolean; fullScreen: boolean }>,
      onWindowFocus: (callback: (focused: boolean) => void) => t.on('app:windowFocus', callback),
      onFullScreen: (callback: (fullScreen: boolean) => void) => t.on('app:fullScreen', callback),
      titleBarDoubleClick: () => t.invoke('app:titleBarDoubleClick'),
      resyncCustomAirports: () =>
        t.invoke('airport:resync-custom') as Promise<{
          synced: boolean;
          count: number;
          diff: number;
        }>,
      onAirportsUpdated: (callback: () => void) => t.on('airports-updated', callback),
      onAppAction: (callback: (action: AppAction) => void) => t.on('app:action', callback),
      takePendingActions: () => t.invoke('app:takePendingActions') as Promise<AppAction[]>,
      pickDirectory: (opts?: { title?: string; defaultPath?: string }) =>
        t.invoke('app:pickDirectory', opts),
    },

    xplaneAPI: {
      getPath: () => t.invoke('xplane:getPath'),
      setPath: (path: string) => t.invoke('xplane:setPath', path),
      changePath: (path: string) => t.invoke('xplane:changePath', path),
      validatePath: (path: string) => t.invoke('xplane:validatePath', path),
      detectInstallations: () => t.invoke('xplane:detectInstallations'),
      browseForPath: () => t.invoke('xplane:browseForPath'),
      // Multi-installation management
      getInstallations: () => t.invoke('xplane:getInstallations'),
      getActiveInstallation: () => t.invoke('xplane:getActiveInstallation'),
      addInstallation: (name: string, path: string) =>
        t.invoke('xplane:addInstallation', name, path),
      removeInstallation: (id: string) => t.invoke('xplane:removeInstallation', id),
      renameInstallation: (id: string, name: string) =>
        t.invoke('xplane:renameInstallation', id, name),
      switchInstallation: (id: string) => t.invoke('xplane:switchInstallation', id),
      writeTaxiRoute: (json: string) => t.invoke('taxi:writeRoute', json),
    },

    navAPI: {
      loadDatabase: (xplanePath?: string) => t.invoke('nav:loadDatabase', xplanePath),
      getStatus: () => t.invoke('nav:getStatus'),
      getVORsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getVORsInRadius', lat, lon, radiusNm),
      getNDBsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getNDBsInRadius', lat, lon, radiusNm),
      getDMEsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getDMEsInRadius', lat, lon, radiusNm),
      getILSInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getILSInRadius', lat, lon, radiusNm),
      getWaypointsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getWaypointsInRadius', lat, lon, radiusNm),
      getAirspacesNearPoint: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getAirspacesNearPoint', lat, lon, radiusNm),
      getAllAirspaces: () => t.invoke('nav:getAllAirspaces'),
      getAirwaySegments: (airwayName: string) => t.invoke('nav:getAirwaySegments', airwayName),
      getGlideSlopesInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getGlideSlopesInRadius', lat, lon, radiusNm),
      getMarkersInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getMarkersInRadius', lat, lon, radiusNm),
      getILSComponentsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getILSComponentsInRadius', lat, lon, radiusNm),
      getApproachAidsInRadius: (lat: number, lon: number, radiusNm: NauticalMiles) =>
        t.invoke('nav:getApproachAidsInRadius', lat, lon, radiusNm),
      getApproachNavaidsByAirport: (airportIcao: string) =>
        t.invoke('nav:getApproachNavaidsByAirport', airportIcao),
      getApproachNavaidsByRunway: (airportIcao: string, runway: string) =>
        t.invoke('nav:getApproachNavaidsByRunway', airportIcao, runway),
      searchNavaids: (query: string, limit?: number) => t.invoke('nav:searchNavaids', query, limit),
      getAirportProcedures: (icao: string) => t.invoke('nav:getAirportProcedures', icao),
      // New API methods
      getDataSources: () => t.invoke('nav:getDataSources'),
      getFaaChartStatus: () => t.invoke('nav:getFaaChartStatus'),
      getFaaCharts: (icao: string) => t.invoke('nav:getFaaCharts', icao),
      getFaaChartPdf: (url: string) => t.invoke('nav:getFaaChartPdf', url),
      setFaaChartDownload: (enabled: boolean) => t.invoke('nav:setFaaChartDownload', enabled),
      downloadFaaCharts: () => t.invoke('nav:downloadFaaCharts'),
      onFaaChartsUpdated: (callback: () => void) => t.on('nav:faaChartsUpdated', callback),
      getATCByFacility: (facilityId: string) => t.invoke('nav:getATCByFacility', facilityId),
      getAllATCControllers: () => t.invoke('nav:getAllATCControllers'),
      getATCForAirport: (icao: string, lat: number, lon: number) =>
        t.invoke('nav:getATCForAirport', icao, lat, lon),
      getHoldingPatterns: (fixId: string) => t.invoke('nav:getHoldingPatterns', fixId),
      getAirportMetadata: (icao: string) => t.invoke('nav:getAirportMetadata', icao),
      getTransitionAltitude: (icao: string) => t.invoke('nav:getTransitionAltitude', icao),
      // Bulk data retrieval for map layers
      getAllHoldingPatterns: () => t.invoke('nav:getAllHoldingPatterns'),
      // Bounds-based queries (SQLite direct - more efficient)
      getNavaidsInBounds: (
        minLat: number,
        maxLat: number,
        minLon: number,
        maxLon: number,
        types?: string[],
        limit?: number
      ) => t.invoke('nav:getNavaidsInBounds', minLat, maxLat, minLon, maxLon, types, limit),
      getWaypointsInBounds: (
        minLat: number,
        maxLat: number,
        minLon: number,
        maxLon: number,
        limit?: number
      ) => t.invoke('nav:getWaypointsInBounds', minLat, maxLat, minLon, maxLon, limit),
      resolveWaypointCoords: (
        waypointId: string,
        region?: string,
        airportLat?: number,
        airportLon?: number
      ) => t.invoke('nav:resolveWaypointCoords', waypointId, region, airportLat, airportLon),
      resolveNavaidCoords: (
        navaidId: string,
        region?: string,
        airportLat?: number,
        airportLon?: number
      ) => t.invoke('nav:resolveNavaidCoords', navaidId, region, airportLat, airportLon),
    },

    launcherAPI: {
      scanAircraft: () => t.invoke('launcher:scanAircraft'),
      getAircraft: () => t.invoke('launcher:getAircraft'),
      getWeatherPresets: () => t.invoke('launcher:getWeatherPresets'),
      launch: (payload: FlightInit, extraArgs?: string[], env?: LaunchEnvVar[]) =>
        t.invoke('launcher:launch', payload, extraArgs, env),
      getAircraftImage: (imagePath: string) => t.invoke('launcher:getAircraftImage', imagePath),
      getAircraftModel: (
        acfPath: string,
        liveryName: string,
        fullTextures: boolean,
        interior?: boolean
      ) => t.invoke('launcher:getAircraftModel', acfPath, liveryName, fullTextures, interior),
      getLiveryPaint: (
        acfPath: string,
        fromLivery: string,
        toLivery: string,
        fullTextures: boolean,
        stems: string[]
      ) => t.invoke('launcher:getLiveryPaint', acfPath, fromLivery, toLivery, fullTextures, stems),
      getHangarScene: () => t.invoke('launcher:getHangarScene'),
      getApronScenery: (belt: string) => t.invoke('launcher:getApronScenery', belt),
      takeReplyChunk: (id: string, start: number, length: number) =>
        t.invoke('launcher:takeReplyChunk', id, start, length),
    },

    flightPlanAPI: {
      openFile: () => t.invoke('flightplan:openFile'),
      fetchRemote: (url: string) => t.invoke('flightplan:fetchRemote', url),
      readFile: (path: string) => t.invoke('flightplan:readFile', path),
      enrich: (fmsData: import('@/types/fms').FMSFlightPlan) =>
        t.invoke('flightplan:enrich', fmsData),
      resolveRoute: (draft: PlanDraft) => t.invoke('flightplan:resolveRoute', draft),
      autoRoute: (request: AutoRouteRequest) => t.invoke('flightplan:autoRoute', request),
      oceanicTracks: () => t.invoke('flightplan:oceanicTracks'),
      exportPlan: (args: PlanExportArgs) => t.invoke('flightplan:exportPlan', args),
      openPerformanceFile: () => t.invoke('performance:openFile'),
      fetchWindsAloft: (points: { latitude: number; longitude: number }[]) =>
        t.invoke('performance:windsAloft', points),
      savePerformanceFile: (args: { fileName: string; content: string }) =>
        t.invoke('performance:saveFile', args),
      getShared: () => t.invoke('plan:get'),
      setShared: (doc: SharedPlanDoc) => t.send('plan:set', doc),
      onSharedChanged: (callback: (doc: SharedPlanDoc) => void) => t.on('plan:changed', callback),
    },

    simbriefAPI: {
      fetchLatest: (pilotId: string) => t.invoke('simbrief:fetchLatest', pilotId),
      downloadFmsFile: (args: { url: string; targetDir: string; filename: string }) =>
        t.invoke('simbrief:downloadFmsFile', args),
      generate: (request: GenerateOfpRequest) => t.invoke('simbrief:generate', request),
      fetchLatestSignedIn: () => t.invoke('simbrief:fetchLatestSignedIn'),
      getAircraft: () => t.invoke('simbrief:aircraft'),
      getUserAirframes: () => t.invoke('simbrief:userAirframes'),
      getFlightplans: () => t.invoke('simbrief:flightplans'),
      fetchFlightplan: (id: string) => t.invoke('simbrief:fetchFlightplan', id),
      getLayouts: () => t.invoke('simbrief:layouts'),
      calculatePerformance: (request: PerformanceRequest) =>
        t.invoke('simbrief:performance', request),
    },

    navigraphAPI: {
      getStatus: () => t.invoke('navigraph:status'),
      startSignIn: () => t.invoke('navigraph:startSignIn'),
      completeSignIn: () => t.invoke('navigraph:completeSignIn'),
      cancelSignIn: () => t.invoke('navigraph:cancelSignIn'),
      signOut: () => t.invoke('navigraph:signOut'),
      onStatus: (callback: (status: NavigraphStatus) => void) =>
        t.on('navigraph:statusChanged', callback),
    },

    // X-Plane Service API - REST + WebSocket
    // REST goes through IPC to main process to avoid CORS issues with localhost
    xplaneServiceAPI: {
      // REST API (via main process)
      isAPIAvailable: () => t.invoke('xplaneService:isAPIAvailable'),
      setPort: (port: number) => t.invoke('xplaneService:setPort', port),
      getCapabilities: () => t.invoke('xplaneService:getCapabilities'),
      startFlight: (payload: unknown) => t.invoke('xplaneService:startFlight', payload),
      getDataref: (name: string) => t.invoke('xplaneService:getDataref', name),
      setDataref: (name: string, value: number | number[]) =>
        t.invoke('xplaneService:setDataref', name, value),
      commandExists: (name: string) => t.invoke('xplaneService:commandExists', name),
      activateCommand: (name: string, duration?: number) =>
        t.invoke('xplaneService:activateCommand', name, duration ?? 0),
      // WebSocket streaming
      startStateStream: () => t.invoke('xplaneService:startStateStream'),
      stopStateStream: () => t.invoke('xplaneService:stopStateStream'),
      forceReconnect: () => t.invoke('xplaneService:forceReconnect'),
      isStreamConnected: () => t.invoke('xplaneService:isStreamConnected'),
      onStateUpdate: (callback: (state: PlaneState) => void) =>
        t.on('xplaneService:stateUpdate', callback),
      onConnectionChange: (callback: (connected: boolean) => void) =>
        t.on('xplaneService:connectionChange', callback),
      onStateClear: (callback: () => void) => t.on('xplaneService:stateClear', callback),
      setTrafficEnabled: (enabled: boolean) => t.invoke('xplaneService:setTrafficEnabled', enabled),
      onTrafficUpdate: (callback: (snapshot: TrafficSnapshot) => void) =>
        t.on('xplaneService:trafficUpdate', callback),
    },

    // Addon Manager API
    addonManagerAPI: {
      gateway: {
        installed: (icao: string) => t.invoke('addon:gateway:installed', icao),
        install: (icao: string, sceneryId: number, force: boolean) =>
          t.invoke('addon:gateway:install', icao, sceneryId, force),
        remove: (icao: string) => t.invoke('addon:gateway:remove', icao),
      },
      scenery: {
        analyze: () => t.invoke('addon:scenery:analyze'),
        sort: (overrides?: Record<string, number>) =>
          t.invoke('addon:scenery:sort', overrides ?? {}),
        setEnabled: (folderNames: string[], enabled: boolean) =>
          t.invoke('addon:scenery:setEnabled', folderNames, enabled),
        saveOrder: (folderNames: string[]) => t.invoke('addon:scenery:saveOrder', folderNames),
        toggle: (folderName: string) => t.invoke('addon:scenery:toggle', folderName),
        deleteScenery: (folderName: string) => t.invoke('addon:scenery:delete', folderName),
        move: (folderName: string, direction: 'up' | 'down') =>
          t.invoke('addon:scenery:move', folderName, direction),
        backup: () => t.invoke('addon:scenery:backup'),
        listBackups: () => t.invoke('addon:scenery:listBackups'),
        restore: (backupPath: string) => t.invoke('addon:scenery:restore', backupPath),
        brokenLinks: () => t.invoke('addon:scenery:brokenLinks'),
        removeBrokenLink: (name: string) => t.invoke('addon:scenery:removeBrokenLink', name),
        details: (folderName: string) => t.invoke('addon:scenery:details', folderName),
        deletePlan: (folderName: string) => t.invoke('addon:scenery:deletePlan', folderName),
        rename: (folderName: string, newName: string) =>
          t.invoke('addon:scenery:rename', folderName, newName),
        relocate: (folderName: string, locationId: string | null) =>
          t.invoke('addon:scenery:relocate', folderName, locationId),
      },
      profiles: {
        state: () => t.invoke('addon:profiles:state'),
        create: (input: import('@/lib/addonManager/profiles/types').ProfileCreateInput) =>
          t.invoke('addon:profiles:create', input),
        update: (id: string, patch: { name?: string; preferenceSetId?: string | null }) =>
          t.invoke('addon:profiles:update', id, patch),
        recapture: (
          id: string,
          modules: import('@/lib/addonManager/profiles/types').ProfileModule[]
        ) => t.invoke('addon:profiles:recapture', id, modules),
        remove: (id: string) => t.invoke('addon:profiles:delete', id),
        apply: (
          target: string | import('@/lib/addonManager/profiles/types').AddonSetup,
          remember: boolean
        ) => t.invoke('addon:profiles:apply', target, remember),
        restorePrevious: () => t.invoke('addon:profiles:restorePrevious'),
        forgetPrevious: () => t.invoke('addon:profiles:forgetPrevious'),
        savePreferences: (name: string) => t.invoke('addon:preferences:save', name),
        applyPreferences: (id: string) => t.invoke('addon:preferences:apply', id),
        deletePreferences: (id: string) => t.invoke('addon:preferences:delete', id),
      },
      browser: {
        // Aircraft
        scanAircraft: () => t.invoke('addon:browser:scanAircraft'),
        toggleAircraft: (folderName: string) =>
          t.invoke('addon:browser:toggleAircraft', folderName),
        deleteAircraft: (folderName: string) =>
          t.invoke('addon:browser:deleteAircraft', folderName),
        lockAircraft: (folderName: string) => t.invoke('addon:browser:lockAircraft', folderName),
        // Plugins
        scanPlugins: () => t.invoke('addon:browser:scanPlugins'),
        togglePlugin: (folderName: string) => t.invoke('addon:browser:togglePlugin', folderName),
        deletePlugin: (folderName: string) => t.invoke('addon:browser:deletePlugin', folderName),
        lockPlugin: (folderName: string) => t.invoke('addon:browser:lockPlugin', folderName),
        // Liveries
        scanLiveries: (aircraftFolder: string) =>
          t.invoke('addon:browser:scanLiveries', aircraftFolder),
        deleteLivery: (aircraftFolder: string, liveryFolder: string) =>
          t.invoke('addon:browser:deleteLivery', aircraftFolder, liveryFolder),
        // Lua Scripts
        scanAllLiveries: () => t.invoke('addon:browser:scanAllLiveries'),
        renameAircraft: (folderName: string, newName: string) =>
          t.invoke('addon:browser:renameAircraft', folderName, newName),
        scanLuaScripts: () => t.invoke('addon:browser:scanLuaScripts'),
        toggleLuaScript: (fileName: string) => t.invoke('addon:browser:toggleLuaScript', fileName),
        deleteLuaScript: (fileName: string) => t.invoke('addon:browser:deleteLuaScript', fileName),
        // Updates
        checkAircraftUpdates: (aircraft: import('@/lib/addonManager/core/types').AircraftInfo[]) =>
          t.invoke('addon:browser:checkAircraftUpdates', aircraft),
        checkPluginUpdates: (plugins: import('@/lib/addonManager/core/types').PluginInfo[]) =>
          t.invoke('addon:browser:checkPluginUpdates', plugins),
        // Icon
        getAircraftIcon: (iconPath: string) => t.invoke('addon:browser:getAircraftIcon', iconPath),
      },
      installer: {
        browse: () => t.invoke('addon:installer:browse'),
        analyze: (filePaths: string[], passwords?: Record<string, string>) =>
          t.invoke('addon:installer:analyze', filePaths, passwords),
        prepareInstall: (items: import('@/lib/addonManager/installer/types').DetectedItem[]) =>
          t.invoke('addon:installer:prepareInstall', items),
        install: (tasks: import('@/lib/addonManager/installer/types').InstallTask[]) =>
          t.invoke('addon:installer:install', tasks),
        locations: {
          list: () => t.invoke('addon:installer:locations:list'),
          add: () => t.invoke('addon:installer:locations:add'),
          remove: (id: string) => t.invoke('addon:installer:locations:remove', id),
        },
        onProgress: (
          callback: (progress: import('@/lib/addonManager/installer/types').InstallProgress) => void
        ) => t.on('addon:installer:progress', callback),
      },
      notes: {
        list: () => t.invoke('addon:notes:list'),
        set: (
          module: import('@/lib/addonManager/notes/store').NoteModule,
          folderName: string,
          note: import('@/lib/addonManager/notes/store').AddonNote
        ) => t.invoke('addon:notes:set', module, folderName, note),
      },
      exportCsv: (
        kind: import('@/lib/addonManager/notes/store').NoteModule,
        rows: (string | number | boolean)[][]
      ) => t.invoke('addon:exportCsv', kind, rows),
    },

    debugAPI: {
      dbTables: () => t.invoke('debug:dbTables'),
      dbQuery: (table: string, limit: number, offset: number) =>
        t.invoke('debug:dbQuery', table, limit, offset),
      dbExec: (sql: string) => t.invoke('debug:dbExec', sql),
    },

    analyticsAPI: {
      getConsent: () => t.invoke('analytics:getConsent'),
      setConsent: (granted: boolean) => t.invoke('analytics:setConsent', granted),
      track: (event: string, properties?: Record<string, unknown>) =>
        t.send('analytics:track', event, properties),
    },

    companionAppsAPI: {
      launch: (input: { exePath: string; args?: string; cwd?: string }) =>
        t.invoke('companion-apps:launch', input),
      pathStatus: (exePath: string) => t.invoke('companion-apps:pathStatus', exePath),
      browseForExe: (currentExePath?: string): Promise<string | null> =>
        t.invoke('companion-apps:browseForExe', currentExePath),
    },

    flightsAPI: {
      list: () => t.invoke('flights:list'),
      get: (id: string) => t.invoke('flights:get', id),
      delete: (id: string) => t.invoke('flights:delete', id),
      clear: () => t.invoke('flights:clear'),
      achievements: () => t.invoke('flights:achievements'),
      liveState: () => t.invoke('flights:liveState'),
      setAircraftHint: (hint: AircraftHint | null) => t.invoke('flights:setAircraftHint', hint),
      setEnabled: (enabled: boolean) => t.invoke('flights:setEnabled', enabled),
      setPlanCruiseAltitude: (feet: number | null) =>
        t.invoke('flights:setPlanCruiseAltitude', feet),
      openFolder: () => t.invoke('flights:openFolder'),
      update: (id: string, input: FlightEditInput) => t.invoke('flights:update', id, input),
      create: (input: FlightEditInput) => t.invoke('flights:create', input),
      exportCsv: () => t.invoke('flights:exportCsv'),
      importCsv: () => t.invoke('flights:importCsv'),
      onEvent: (callback: (event: FlightRecorderEvent) => void) => t.on('flights:event', callback),
    },

    xpLogAPI: {
      read: (): Promise<XPLogReadResult> => t.invoke('xp-log:read'),
      openExternal: (): Promise<XPLogOpenResult> => t.invoke('xp-log:openExternal'),
    },
    remoteAccessAPI: {
      getStatus: () => t.invoke('remote:getStatus'),
      setEnabled: (enabled: boolean) => t.invoke('remote:setEnabled', enabled),
      resetToken: () => t.invoke('remote:resetToken'),
      setPort: (port: number) => t.invoke('remote:setPort', port),
      disconnectAll: () => t.invoke('remote:disconnectAll'),
      onStatusChanged: (callback: (status: RemoteAccessStatus) => void) =>
        t.on('remote:statusChanged', callback),
    },
    assistantAPI: {
      getStatus: () => t.invoke('assistant:getStatus'),
      setEnabled: (enabled: boolean) => t.invoke('assistant:setEnabled', enabled),
      resetToken: () => t.invoke('assistant:resetToken'),
      /** Opens the folder holding that app's config file; false when the folder is not there. */
      openConfigFolder: (clientId: string) => t.invoke('assistant:openConfigFolder', clientId),
      onStatusChanged: (callback: (status: AssistantAccessStatus) => void) =>
        t.on('assistant:statusChanged', callback),
      /** A tool call from an assistant, to run in this window. */
      onCommand: (callback: (request: { id: number; command: AssistantCommand }) => void) =>
        t.on('assistant:command', callback),
      sendResult: (id: number, outcome: AssistantToolOutcome) =>
        t.invoke('assistant:result', id, outcome),
    },
  } as BridgeApis;
}

export interface BridgeChannels {
  invoke: string[];
  send: string[];
  push: string[];
}

/** Every channel the surface uses, found by building it with a recording transport. */
export function collectChannels(): BridgeChannels {
  const invoke = new Set<string>();
  const send = new Set<string>();
  const push = new Set<string>();
  const apis = buildBridgeApis(
    {
      invoke: async (channel) => void invoke.add(channel),
      send: (channel) => void send.add(channel),
      on: (channel) => {
        push.add(channel);
        return () => undefined;
      },
    },
    {
      platform: 'linux',
      isRemoteClient: false,
      setZoomFactor: () => undefined,
      getZoomFactor: () => 1,
      getFilePathForDrop: () => '',
      versions: { node: () => '', chrome: () => '', electron: () => '' },
    }
  );
  const walk = (value: unknown) => {
    if (typeof value === 'function') {
      (value as (...args: unknown[]) => unknown)();
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  Object.entries(apis)
    .filter(([key]) => key !== 'versions')
    .forEach(([, api]) => walk(api));
  return { invoke: [...invoke], send: [...send], push: [...push] };
}
