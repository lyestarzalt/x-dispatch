import {
  BrowserWindow,
  ClipboardItem,
  Menu,
  Tray,
  app,
  clipboard,
  dialog,
  nativeImage,
  nativeTheme,
  net,
  screen,
  session,
  shell,
  systemPreferences,
} from 'electron';
import windowStateKeeper from 'electron-window-state';
import * as Sentry from '@sentry/electron/main';
import * as fs from 'fs';
import { execFile } from 'node:child_process';
import os from 'node:os';
import type { StatementSync } from 'node:sqlite';
import path from 'path';
import { HttpSource, type UpdateInfo, UpdateManager, VelopackApp } from 'velopack';
import {
  FIELD_NAVAID_REACH_NM,
  FIELD_NAVAID_TYPES,
  navaidFieldObjects,
  parseApproachLights,
  parseFieldObjects,
} from '@/lib/airportBuildings/fieldObjects';
import { parseJetways } from '@/lib/airportBuildings/jetways';
import { MAX_WIND_POINTS, windsAloftUrl } from '@/lib/performance/windsAloft';
import { errorMessage } from '@/lib/utils/errors';
import { isRecord } from '@/lib/utils/typeGuards';
import type { NauticalMiles } from '@/types/units';
import { CONTENT_SECURITY_POLICY } from './config/csp';
import { NAVIGRAPH_RELAY_URL, PROJECT_WEBSITE } from './config/links';
import { registerAddonManagerIPC } from './lib/addonManager/ipc';
import type { DdsPixels } from './lib/aircraftModel/dds';
import {
  airportGroundInWorker,
  airportSceneInWorker,
  stopBuildingsWorker,
} from './lib/airportBuildings/buildingsWorker';
import type { AirportBuildingsRequest } from './lib/airportBuildings/loadAirportBuildings';
import { loadAirportScene } from './lib/airportBuildings/loadAirportScene';
import { loadAirportGround } from './lib/airportGround/loadAirportGround';
import { withHeaderAirportIds, withShownPlanAirports } from './lib/airports/xplaneCode';
import { scaleBucket, widthBucket } from './lib/analytics/buckets';
import { ANALYTICS_SHORTCUTS, type AnalyticsConsentState } from './lib/analytics/events';
import { initMainAnalytics, setAnalyticsUpdateContext } from './lib/analytics/mainAnalytics';
import { recordWindowShown, withStartupTiming } from './lib/analytics/startupTiming';
import { initAssistantAccess, stopAssistantAccess } from './lib/assistant';
import { createAssetStore } from './lib/bridge/assetStore';
import { detachLarge } from './lib/bridge/largeReply';
import { getCliFlags, parseAndApply, printHelpAndExit, printVersionAndExit } from './lib/cli';
import { registerCompanionAppsIPC } from './lib/companionApps/ipc';
import {
  getDbPath,
  getSqlite,
  initDb,
  isDbReady,
  recoverFromCorruption,
  wasDbClosed,
} from './lib/db';
import { parsePresenceRequest } from './lib/discordPresence/activity';
import { DISCORD_CLIENT_ID, DiscordPresence } from './lib/discordPresence/client';
import { createDiscordConnection } from './lib/discordPresence/discordConnection';
import { registerFlightRecorderIPC } from './lib/flightRecorder/ipc';
import { type SimPresence, createSimPresence } from './lib/flightStrip/simPresence';
import {
  type ScreenPoint,
  type ScreenRect,
  clampStripBounds,
  draggedStripBounds,
  parseStripDragPhase,
} from './lib/flightStrip/windowDrag';
import { type Size, fitWindowToContent, parseContentSize } from './lib/flightStrip/windowFit';
import {
  DEFAULT_FLIGHT_STRIP_WINDOW_OPTIONS,
  type FlightStripGripRect,
  type FlightStripWindowOptions,
  applyFlightStripMouse,
  applyFlightStripWindowOptions,
  cursorOnGrip,
  gripRectToScreen,
  parseFlightStripWindowOptions,
  parseGripRects,
} from './lib/flightStrip/windowOptions';
import { routeWithFallback } from './lib/flightplan/builder/autoRouteFallback';
import { autoRouteInWorker, stopAutoRouteWorker } from './lib/flightplan/builder/autoRouteWorker';
import { NAT_TRACK_RE } from './lib/flightplan/builder/routeTokens';
import type {
  AirwayPreference,
  PlanExportArgs,
  RestrictedAirspacePolicy,
} from './lib/flightplan/builder/types';
import { appendCorteRoute } from './lib/flightplan/export/exportFile';
import { resolveExportDir } from './lib/flightplan/export/exportFolders';
import { isPlanExportFormatId, planExportFormat } from './lib/flightplan/export/formats';
import { registerSharedPlanIpc } from './lib/flightplan/sharedPlanIpc';
import {
  MENU_COMMANDS,
  type MenuChecks,
  type MenuCommand,
  buildAppMenuTemplate,
  parseMenuChecks,
} from './lib/nativeShell/appMenu';
import {
  APP_URL_SCHEME,
  type AppAction,
  findAppUrlInArgv,
  parseAppUrl,
  remoteFileUrlOf,
} from './lib/nativeShell/appUrl';
import { createCrashRecovery } from './lib/nativeShell/crashRecovery';
import {
  DEFAULT_DESKTOP_PREFS,
  type DesktopPrefs,
  parseDesktopPrefs,
} from './lib/nativeShell/desktopPrefs';
import {
  LINUX_DESKTOP_FILE,
  LINUX_MIME_FILE,
  findFmsFileInArgv,
  isFmsFileArg,
  linuxDesktopEntry,
  linuxMimePackage,
  windowsFmsRegistryCommands,
} from './lib/nativeShell/fileAssociations';
import {
  DEFAULT_NATIVE_LABELS,
  type NativeLabels,
  parseNativeLabels,
} from './lib/nativeShell/labels';
import { type MenuItemLike, serializeMenu } from './lib/nativeShell/menuSerialization';
import { isAllowedNavigation } from './lib/nativeShell/navigationGuard';
import { createPendingActions } from './lib/nativeShell/pendingActions';
import {
  type RecentAirport,
  addRecentAirport,
  buildDockMenuTemplate,
  buildJumpListCategories,
  parseRecentAirports,
} from './lib/nativeShell/recentAirports';
import { buildTextContextMenu } from './lib/nativeShell/textContextMenu';
import { NavigraphSession } from './lib/navigraph/session';
import { initRemoteAccess, stopRemoteAccess } from './lib/remote';
import { broadcast, handle, on } from './lib/remote/handlerRegistry';
import { isDbClosedEvent } from './lib/sentry/dbClosedErrors';
import { isDiskFullEvent } from './lib/sentry/diskFullErrors';
import { readLogTail } from './lib/sentry/logTail';
import { createOncePerSession } from './lib/sentry/oncePerSession';
import { scrubEventPaths } from './lib/sentry/scrubPaths';
import { TRANSIENT_NET_ERROR_PATTERN } from './lib/sentry/transientNetErrors';
import {
  SIMBRIEF_AIRCRAFT_URL,
  SIMBRIEF_USER_AIRFRAMES_URL,
  type SimbriefAircraft,
  parseSimbriefAircraft,
  parseUserAirframes,
} from './lib/simbrief/aircraft';
import { validateDownloadArgs } from './lib/simbrief/downloadValidation';
import {
  FLIGHT_ID_RE,
  SIMBRIEF_FLIGHTPLANS_URL,
  SIMBRIEF_INPUTS_URL,
  type SimbriefLayout,
  answerShape,
  parseFlightList,
  parseLayouts,
} from './lib/simbrief/flightList';
import {
  SIMBRIEF_GENERATE_URL,
  SIMBRIEF_LATEST_URL,
  buildGenerateForm,
  describeGenerateForm,
  parseGenerateResponse,
  parseSignedInResponse,
  validateGenerateRequest,
} from './lib/simbrief/generate';
import {
  type OfpHttpResult,
  isSimbriefUser,
  parseOfpResponse,
  simbriefFetchUrl,
} from './lib/simbrief/ofp';
import {
  type PerformanceResult,
  parsePerformanceResponse,
  performanceUrl,
  validatePerformanceRequest,
} from './lib/simbrief/performanceCalc';
import type { StartupFailureReport } from './lib/startup/startupFallback';
import {
  type GuidanceRoutes,
  NO_GUIDANCE_ROUTES,
  parseGuidanceRoutes,
} from './lib/taxiGuidance/windowRoutes';
import { trafficModelRoots } from './lib/trafficModels/loadTrafficModels';
import { askTrafficModels, stopTrafficModelsWorker } from './lib/trafficModels/trafficModelsWorker';
import type { WantedModel } from './lib/trafficModels/types';
import {
  type ManifestVersion,
  initialBetaChoice,
  planUpdateChannel,
  updateChannel,
} from './lib/updater/channel';
import {
  detectInstallKind,
  downloadedUpdateFacts,
  updateFailureReason,
} from './lib/updater/updateAnalytics';
import { createUpdateStatusStore, parseReleaseVersion } from './lib/updater/updateStatus';
import logger, { getLogPath, startSessionLog } from './lib/utils/logger';
import { logStartupEnvironment } from './lib/utils/startupLog';
import {
  climbsOut,
  isInvalidCoords,
  isValidICAO,
  isValidLatitude,
  isValidLongitude,
  isValidRunway,
  isValidSceneryId,
  isValidSearchQuery,
  validateCoordinates,
} from './lib/utils/validation';
import {
  clearVatsimSectorData,
  getVatsimSectorData,
  getVatsimSectorStatus,
  onVatsimSectorDataUpdated,
  refreshVatsimSectorData,
} from './lib/vatsimSectors/service';
import type { StartFlightFailure, StartFlightResult } from './lib/xplaneServices/client/restClient';
import { getXPlaneDataManager, isSetupComplete } from './lib/xplaneServices/dataService';
import { resyncCustomScenery } from './lib/xplaneServices/dataService/airports';
import {
  airportCodes,
  getAirportScenery,
} from './lib/xplaneServices/dataService/airports/airportCache';
import { loadSurfaceTexture } from './lib/xplaneServices/dataService/airports/surfaceTextures';
import {
  acknowledgeSimulationNotice,
  addInstallation,
  getActiveInstallation,
  getActiveInstallationName,
  getAnalyticsConsent,
  getCrashReportId,
  getFaaChartCachePath,
  getFaaChartDownload,
  getFaaChartPdfCachePath,
  getFaaCopterCachePath,
  getInstallations,
  getSendCrashReports,
  getSimulationNoticeAcknowledged,
  getStoredXPlaneVersion,
  removeInstallation,
  renameInstallation,
  setActiveInstallation,
  setAnalyticsConsent,
  setFaaChartDownload,
  setSendCrashReports,
} from './lib/xplaneServices/dataService/config';
import {
  clearDownloadedFaaCharts,
  configureFaaChartDownload,
  downloadFaaCharts,
  onFaaChartsUpdated,
  requestFaaCharts,
} from './lib/xplaneServices/dataService/navdata/faaChartDownload';
import {
  type FaaChartSettings,
  faaChartStatus,
  faaChartsForAirport,
} from './lib/xplaneServices/dataService/navdata/faaChartIndexLoader';
import {
  configureFaaChartPdf,
  loadFaaChartPdf,
} from './lib/xplaneServices/dataService/navdata/faaChartPdf';
import {
  clearDownloadedFaaCopter,
  configureFaaCopterDownload,
  downloadFaaCopter,
  faaCopterDownloadState,
  faaFixNear,
  onFaaCopterUpdated,
  requestFaaCopter,
} from './lib/xplaneServices/dataService/navdata/faaCopterDownload';
import { loadRequiredStartupData } from './lib/xplaneServices/dataService/startupLoader';
import type { AirportSource } from './lib/xplaneServices/dataService/types';
import type { LaunchFailure, LaunchResult } from './lib/xplaneServices/launch';
import { parseLaunchEnv } from './lib/xplaneServices/launch/launchEnv';
import { registerXPlaneLogIPC } from './lib/xplaneServices/log/ipc';
import { ResolvedAirportProcedures } from './types/navigation';
import type { SimBriefFetchResult } from './types/simbrief';
import type { LoadingProgress, PlaneState } from './types/xplane';

/** Named NAT track fixes are looked up within this radius of the nearest track coordinate. */
const TRACK_FIX_SEARCH_NM = 1500;

// E2E test isolation: Playwright sets this env var to redirect userData (config.json,
// xplane-data.db, settings.json, logs) into a per-test temp dir. Must run BEFORE any
// app.getPath('userData') call below and before the instance lock, which is keyed on
// it. Production users never set this — it's read-only from the parent process.
if (process.env.E2E_USER_DATA_DIR) {
  app.setPath('userData', process.env.E2E_USER_DATA_DIR);
}

// One copy per user. A second launch hands its link or file to the running copy
// (the 'second-instance' handler below) and quits. `app.quit()` does not stop
// this script, so nothing that belongs to a session may run in that copy: it
// cleared the running session's log, and its startup bound the tablet port the
// first copy held ("EADDRINUSE 0.0.0.0:8480" in the logs, Windows only).
const isPrimaryInstance = app.requestSingleInstanceLock();
if (isPrimaryInstance) startSessionLog(process.argv);
else app.quit();

// The large arrays of 3D model replies, until the window takes them back (see `detachLarge`).
const replyAssets = createAssetStore();
/** A reply that may carry hundreds of megabytes, with its large arrays left for the window to take. */
const sendLarge = <T>(reply: T): T => detachLarge(reply, (bytes) => replyAssets.keep(bytes));

// Velopack runs the app for its install, update and uninstall hooks and ends those runs
// itself; it also applies an update downloaded in the previous session before boot.
if (app.isPackaged) {
  try {
    // Updates are applied on restart or quit, once checked against the user's channel.
    VelopackApp.build()
      .setLogger((level, msg) => {
        // Velopack logs its transport failures (TLS, DNS, timeouts) at error; they
        // describe the user's network. A failed check or download is filed from the
        // update code once it has been classified, so nothing is lost here.
        if (level === 'error' || level === 'warn') logger.main.warn(`[Velopack] ${msg}`);
        else if (level === 'info') logger.main.info(`[Velopack] ${msg}`);
      })
      .setAutoApplyOnStartup(false)
      .run();
  } catch (err) {
    logger.main.error('Velopack startup failed', err);
  }
}

// Squirrel.Windows runs the app for install, update and uninstall hooks (shortcut
// handling); those runs quit without booting so they never race the real instance.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- must run synchronously before any other code
const squirrelHookRun: boolean = require('electron-squirrel-startup');
if (squirrelHookRun) app.quit();

// CLI parsing — must run before Electron init so --help/--version can exit
// before any window opens. Unknown flags are logged but don't block boot.
const cliResult = parseAndApply(process.argv);
if (cliResult.flags.help) {
  printHelpAndExit(app.getVersion());
}
if (cliResult.flags.version) {
  printVersionAndExit(app.getVersion());
}
for (const u of cliResult.unknownWithSuggestions) {
  logger.main.warn(
    `Unknown flag: ${u.flag}${u.suggestion ? `. Did you mean ${u.suggestion}?` : ''}`
  );
}

// TODO: Memory optimization - consider lazy nav data loading, limit MapLibre tile cache

// This reads config.json directly since getSendCrashReports() uses app.getPath which works before ready
const shouldInitSentry = (() => {
  try {
    const configPath = path.join(app.getPath('userData'), 'config.json');
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      return config.sendCrashReports ?? true; // Default: enabled (opt-out)
    }
    return true; // Default for new installs
  } catch {
    return true; // Default on error
  }
})();

// A development run throws stale-bundle errors that no user will ever see; the
// renderer already stays off under Vite, and the main process follows suit.
if (shouldInitSentry && app.isPackaged) {
  Sentry.init({
    dsn: 'https://0279f306474c382f68b1605fb27be652@o4508345478742016.ingest.de.sentry.io/4510878234837072',
    environment: 'production',
    release: `x-dispatch@${app.getVersion()}`,
    // The default depth of 3 flattens a refused flight payload's aircraft,
    // weight and start objects to "[Object]" in the flight_rejection context.
    normalizeDepth: 7,
    // v11 infers the user IP by default; nothing here needs it and v10 never sent it.
    dataCollection: { userInfo: false },
    tracesSampleRate: 1.0,
    // No eventLoopBlockIntegration: its add-on (@sentry/node-native-stacktrace
    // 0.5.2) reads the AsyncLocalStorage map from inside a V8 interrupt, which
    // Electron 45's V8 forbids, and aborted the main process on 2.14 and 2.15.
    // The child-process-gone handler below files those events with a fingerprint;
    // the SDK's own message would file each one a second time (X-DISPATCH-9K).
    integrations: [
      Sentry.startupTracingIntegration(),
      Sentry.childProcessIntegration({ events: false }),
    ],
    ignoreErrors: [TRANSIENT_NET_ERROR_PATTERN],
    beforeSend(event, hint) {
      // Disk-full failures describe the user's machine, not a defect here, and
      // every writer we have reports them differently — too path-dependent for
      // an ignoreErrors pattern, so they get dropped here instead.
      if (isDiskFullEvent(event, hint?.originalException)) return null;
      // A request still running when the app closed its database on quit.
      if (isDbClosedEvent(event, wasDbClosed())) return null;
      // File errors quote full paths, which name the account; an issue title must not.
      scrubEventPaths(event);
      // The end of the app log rides along, so an issue carries the steps that
      // led to it instead of a bare stack trace.
      const logTail = readLogTail(getLogPath());
      if (logTail) {
        hint.attachments = [
          ...(hint.attachments ?? []),
          { filename: 'x-dispatch.log', data: logTail, contentType: 'text/plain' },
        ];
      }
      return event;
    },
  });
  // Anonymous per-install ID, so an issue shows how many installs it hits and a
  // tester can quote the ID with a report. Renderer events set it in bootstrap.
  const crashReportId = getCrashReportId();
  if (crashReportId) Sentry.setUser({ id: crashReportId });
  // Last detected sim version; refreshed by the data manager once it detects again.
  Sentry.setTag('xplane.version', getStoredXPlaneVersion()?.version ?? 'unknown');
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
if (process.platform === 'win32' && require('electron-squirrel-startup')) app.quit();

app.name = 'X-Dispatch';

// The terminal the app was started from can go away while it runs (a dev restart, a closed
// shell). Writing a log line to it then fails, and with nobody listening that failure was an
// uncaught exception, logged in turn to the same dead terminal: 1,436 times in one second.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error;
  });
}

process.on('uncaughtExceptionMonitor', (error) => {
  logger.main.error('Uncaught exception in main process', error);
  recoverFromCorruption(error);
});

process.on('unhandledRejection', (reason) => {
  // A corrupt cache would fail every launch; rebuild it instead.
  if (recoverFromCorruption(reason)) return;
  logger.main.error(
    'Unhandled promise rejection in main process',
    reason instanceof Error ? reason : new Error(String(reason))
  );
});

let isQuitting = false;

/**
 * Settles once the cached data has been checked against the files on disk. The
 * check reads the Custom Scenery folder, which can take seconds, so it runs
 * behind the loading screen instead of before the window opens; the loading
 * status waits for it.
 */
let cacheChecked: Promise<void> = Promise.resolve();

async function checkCache(manager: ReturnType<typeof getXPlaneDataManager>): Promise<void> {
  try {
    await manager.initFromCache();
  } catch (err) {
    // Quitting closes the database under the check; nothing is left to load.
    if (isQuitting) return;
    // The loading screen then finds nothing cached and loads from the files.
    logger.main.error('Checking the data cache failed', err);
    return;
  }
  const sources = manager.getDataSources();
  if (sources?.global) {
    logger.main.info(
      `Nav Data: ${sources.global.source}${sources.global.cycle ? ` (AIRAC ${sources.global.cycle})` : ''}`
    );
  }
}

app.on('render-process-gone', (_event, webContents, details) => {
  if (details.reason === 'clean-exit') return;
  // Closing the app on Windows tears the renderer down as "killed"; not a crash.
  if (isQuitting) return;
  if (rendererKillRequested && details.reason === 'killed') {
    // The unresponsive dialog asked for this kill; the reload is already on its way.
    rendererKillRequested = false;
    return;
  }

  let url: string | undefined;
  try {
    url = webContents.getURL();
  } catch {
    // Ignore inaccessible webContents metadata; the crash reason is enough.
  }
  // "killed" outside a quit is the OS or the user ending the renderer (exit code
  // 15 on macOS, Sentry X-DISPATCH-4E). Reopen the window, file nothing.
  if (details.reason === 'killed') {
    logger.main.warn(`Renderer process killed, exitCode=${details.exitCode}`);
    recoverCrashedWindow(webContents);
    return;
  }

  // The URL carries the user's install path, so letting it reach the grouping
  // algorithm would shard one crash across every machine that hits it. Group on
  // the reason alone and keep the URL as message detail.
  Sentry.withScope((scope) => {
    scope.setFingerprint(['render-process-gone', details.reason]);
    logger.main.error(
      'Renderer process gone',
      new Error(
        [`reason=${details.reason}`, `exitCode=${details.exitCode}`, url ? `url=${url}` : null]
          .filter(Boolean)
          .join(', ')
      )
    );
  });

  recoverCrashedWindow(webContents);
});

app.on('child-process-gone', (_event, details) => {
  if (details.reason === 'clean-exit') return;
  // GPU and network services go down with the app; only report them mid-session.
  if (isQuitting) return;
  // "killed" is the OS or the user ending the helper (exit code 15), and Chromium
  // restarts it on its own. Nothing of ours went wrong (Sentry X-DISPATCH-4D, -4F).
  if (details.reason === 'killed') return;

  const fingerprint = [
    'child-process-gone',
    details.type,
    details.reason,
    details.serviceName,
  ].filter((part): part is string => Boolean(part));
  const detail = [
    `type=${details.type}`,
    `reason=${details.reason}`,
    `exitCode=${details.exitCode}`,
    details.serviceName ? `service=${details.serviceName}` : null,
    details.name ? `name=${details.name}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  // Chromium starts the helper again by itself, and one that keeps dying would file the
  // same event at every restart: the first of a session is filed, the rest only logged.
  if (!firstChildCrashThisSession(fingerprint.join('/'))) {
    logger.main.warn(`Electron child process gone again: ${detail}`);
    return;
  }

  // Group by what actually died. The Error is built at a single call site, so
  // without an explicit fingerprint Sentry buckets every child-process-gone
  // event into one issue — a GPU crash ends up indistinguishable from a routine
  // network-service restart. type/reason/service are all low-cardinality; the
  // exit code stays in the message as detail rather than splitting the group.
  Sentry.withScope((scope) => {
    scope.setFingerprint(fingerprint);
    logger.main.error('Electron child process gone', new Error(detail));
  });
});

const firstChildCrashThisSession = createOncePerSession();

let dataManager: ReturnType<typeof getXPlaneDataManager>;
let mainWindow: BrowserWindow | null = null;
let isLoading = false;
const sessionStartTime = Date.now();
const analytics = initMainAnalytics();
/** What a launch failure report says about the setup it happened on. */
function launchEnvironment(
  payload: import('./lib/xplaneServices/client/generated/xplaneApi').FlightInit | undefined
): import('./lib/xplaneServices/launch/launchReport').LaunchEnvironment {
  // Reporting must never be what breaks a launch: every lookup here may fail.
  let version: ReturnType<typeof dataManager.getXPlaneVersion> = null;
  try {
    version = dataManager.getXPlaneVersion();
  } catch (err) {
    logger.launcher.warn('Could not read the X-Plane version for a launch report', err);
  }
  return {
    xplaneVersion: version?.raw ?? null,
    xplaneSteam: version?.isSteam ?? false,
    appVersion: app.getVersion(),
    platform: process.platform,
    airport: getAirportScenery(
      payload?.ramp_start?.airport_id ?? payload?.runway_start?.airport_id
    ),
  };
}
/** How long a failure report waits for the scenery pack list before going without it. */
const XPLANE_PACKS_TIMEOUT_MS = 5_000;

/**
 * Adds X-Plane's view of the start airport to a failure report: which enabled
 * pack in `scenery_packs.ini` it reads the airport from, and how many declare
 * it. Reads only. Never rejects: the report goes out without it on any trouble.
 */
async function withXPlanePacks<
  E extends import('./lib/xplaneServices/launch/launchReport').LaunchEnvironment,
>(
  environment: E,
  payload: import('./lib/xplaneServices/client/generated/xplaneApi').FlightInit | undefined
): Promise<E> {
  try {
    const icao = payload?.ramp_start?.airport_id ?? payload?.runway_start?.airport_id;
    const xplanePath = dataManager.getXPlanePath();
    if (!icao || !xplanePath) return environment;
    const [{ SceneryManager }, { packForAirport }] = await Promise.all([
      import('./lib/addonManager/scenery/SceneryManager'),
      import('./lib/addonManager/scenery/conflicts'),
    ]);
    let timer: NodeJS.Timeout | undefined;
    const scenery = await Promise.race([
      new SceneryManager(xplanePath).analyze(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), XPLANE_PACKS_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));
    if (!scenery?.ok) return environment;
    const packs = packForAirport(scenery.value, icao);
    return { ...environment, xplanePacks: packs ?? { winner: null, count: 0 } };
  } catch (err) {
    logger.launcher.warn('Could not read the scenery packs for a launch report', err);
    return environment;
  }
}

let launcherModule: typeof import('./lib/xplaneServices/launch') | null = null;
let xplaneModule: typeof import('./lib/xplaneServices/client') | null = null;
/** Translated by the renderer; English until its first push. */
let nativeLabels: NativeLabels = DEFAULT_NATIVE_LABELS;
const crashRecovery = createCrashRecovery();
/** Set while the unresponsive dialog restarts the renderer, so the kill is not treated as a crash. */
let rendererKillRequested = false;
let unresponsiveDialogOpen = false;
/**
 * Actions from links, held until the renderer is listening. A link on a cold
 * start arrives before the window exists; the renderer drains the queue once
 * it mounts and takes later actions as pushes.
 */
const pendingAppActions = createPendingActions<AppAction>();
/** Files the OS asked us to open; the only paths `flightplan:readFile` will read. */
const openableFiles = new Set<string>();
let recentAirports: RecentAirport[] = [];
/** From Settings; defaults until the renderer's first push. */
let desktopPrefs: DesktopPrefs = DEFAULT_DESKTOP_PREFS;
/** Which Map menu switches are on, as the main window last reported. */
let menuChecks: MenuChecks = {};
/** Windows: the icon next to the clock while the pilot keeps the app running there. */
let tray: Tray | null = null;
/** Idle until the main window pushes the pilot's choice; then it follows Discord coming and going. */
const discordPresence = new DiscordPresence({
  startedAtMs: sessionStartTime,
  createConnection: () => createDiscordConnection(DISCORD_CLIENT_ID, process.pid),
  log: logger.main,
});
/** Menu command ids as the analytics allow-list spells them. */
const MENU_COMMAND_ANALYTICS = Object.fromEntries(
  MENU_COMMANDS.map((c) => [c, c.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)])
) as Record<MenuCommand, (typeof ANALYTICS_SHORTCUTS)[number]>;

/**
 * Whether an IPC message came from the main window. A destroyed window throws on
 * `webContents`, and `mainWindow` is never cleared (Sentry X-DISPATCH-5Q).
 */
function isFromMainWindow(event: Electron.IpcMainEvent): boolean {
  return (
    mainWindow !== null && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents
  );
}

/** A crashed main window would otherwise stay blank until the user restarts the app. */
function recoverCrashedWindow(webContents: Electron.WebContents): void {
  const win = mainWindow;
  if (isQuitting || !win || win.isDestroyed() || webContents !== win.webContents) return;

  if (crashRecovery.onCrash(Date.now()) === 'reload') {
    logger.main.warn('Reloading the main window after a renderer crash');
    win.webContents.reload();
    return;
  }

  const { crash } = nativeLabels;
  void dialog
    .showMessageBox(win, {
      type: 'error',
      message: crash.title,
      detail: crash.message,
      buttons: [crash.reload, crash.quit],
      defaultId: 0,
      cancelId: 1,
    })
    .then(({ response }) => {
      if (win.isDestroyed()) return;
      if (response === 0) win.webContents.reload();
      else app.quit();
    });
}

/**
 * A hung renderer is a frozen or blank window with no error anywhere. Ask, the way VS Code
 * does: reload it, keep waiting, or quit. A hung page may not take a plain reload, so the
 * reload starts it in a fresh process.
 */
async function askAboutUnresponsiveWindow(win: BrowserWindow): Promise<void> {
  if (unresponsiveDialogOpen || isQuitting || win.isDestroyed()) return;
  unresponsiveDialogOpen = true;
  const { crash, unresponsive } = nativeLabels;
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: unresponsive.title,
      detail: unresponsive.message,
      buttons: [crash.reload, unresponsive.wait, crash.quit],
      defaultId: 1,
      cancelId: 1,
    });
    if (win.isDestroyed()) return;
    if (response === 0) {
      logger.main.warn('Reloading the main window after it stopped responding');
      rendererKillRequested = true;
      win.webContents.forcefullyCrashRenderer();
      win.webContents.reload();
    } else if (response === 2) {
      app.quit();
    }
  } finally {
    unresponsiveDialogOpen = false;
  }
}

/** Only the desktop window: a tablet must not have Settings pop open from the PC's menu. */
function openSettingsInMainWindow(tab: 'about' | null = null): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send('app:openSettings', tab);
}

function installAppMenu(): void {
  const template = buildAppMenuTemplate({
    platform: process.platform,
    isPackaged: app.isPackaged,
    appName: app.getName(),
    labels: nativeLabels.menu,
    checks: menuChecks,
    // The dock menu's items without its heading: the submenu's own label says what they are.
    recentAirports: buildDockMenuTemplate(
      desktopPrefs.recentAirportsMenu ? recentAirports : [],
      { recentAirports: nativeLabels.menu.recentAirports },
      (icao) => dispatchAppAction({ kind: 'airport', icao })
    ).slice(1),
    actions: {
      openSettings: () => openSettingsInMainWindow(),
      checkForUpdates: () => {
        openSettingsInMainWindow('about');
        void checkForUpdatesNow();
      },
      openExternal: (url) => void shell.openExternal(url),
      toggleDevTools: () => BrowserWindow.getFocusedWindow()?.webContents.toggleDevTools(),
      command: runMenuCommand,
    },
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * A menu item or its accelerator. What main can do itself it does here; the
 * rest goes to the desktop window's renderer, which owns the stores.
 */
function runMenuCommand(command: MenuCommand): void {
  analytics.track('shortcut_used', { shortcut: MENU_COMMAND_ANALYTICS[command] });
  const focused = BrowserWindow.getFocusedWindow();
  switch (command) {
    case 'closeWindow':
      // The flight strip has no dialogs to close first.
      if (focused && focused !== mainWindow) {
        focused.close();
        return;
      }
      break;
    case 'flightStripWindow':
      toggleFlightStripWindow();
      return;
    case 'focusSearch':
      // The toolbar listens on its own channel; the tablet gets it too.
      broadcast('focus-search');
      return;
    case 'openLogs':
      shell.showItemInFolder(getLogPath());
      return;
  }
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  // Locking the strip happens over the simulator; X-Dispatch stays in the background.
  if (command !== 'closeWindow' && command !== 'flightStripLock') focusMainWindow();
  win.webContents.send('app:menuCommand', command);
}

async function getXPlaneModule() {
  if (!xplaneModule) {
    xplaneModule = await import('./lib/xplaneServices/client');
  }
  return xplaneModule;
}

async function getLauncherModule() {
  if (!launcherModule) {
    launcherModule = await import('./lib/xplaneServices/launch');
  }
  return launcherModule;
}

/** One stream subscription per UI: a desktop window or a tablet. */
function streamSubscriberId(event: { sender: { id: string | number } }): string {
  return typeof event.sender.id === 'string' ? event.sender.id : `webcontents:${event.sender.id}`;
}

function sendLoadingProgress(progress: LoadingProgress) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    broadcast('loading-progress', progress);
  }
}

/**
 * Default timeout for outbound HTTP requests proxied through the main
 * process. Keeps the app from silently hanging forever when an upstream
 * (e.g. IVAO API, VATSIM, AVWX) goes unreachable. Caller can override.
 */
const DEFAULT_PROXY_FETCH_TIMEOUT_MS = 15_000;

async function proxyFetch(
  url: string,
  opts: {
    timeoutMs?: number;
    maxBytes?: number;
    /** GET unless a body is given. */
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    /** Statuses that are an ordinary answer here (a sign-in still pending), so not logged. */
    quietStatuses?: readonly number[];
  } = {}
): Promise<{ data: string | null; error: string | null; statusCode?: number }> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_PROXY_FETCH_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? Infinity;
  const startedAt = Date.now();

  return new Promise((resolve) => {
    const request = net.request({ url, method: opts.method ?? (opts.body ? 'POST' : 'GET') });
    request.setHeader('User-Agent', `X-Dispatch/${app.getVersion()}`);
    for (const [name, value] of Object.entries(opts.headers ?? {})) {
      request.setHeader(name, value);
    }
    let data = '';
    let received = 0;
    let settled = false;

    const settle = (result: { data: string | null; error: string | null; statusCode?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      if (result.error && !opts.quietStatuses?.includes(result.statusCode ?? -1)) {
        logger.main.warn(`proxyFetch ${url} failed in ${elapsed}ms: ${result.error}`);
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      // Aborting net.request fires the 'error' handler with "net::ERR_ABORTED";
      // we settle first with our own error so the caller sees "Timeout" instead.
      try {
        request.abort();
      } catch {
        // request may already be settling
      }
      settle({ data: null, error: `Timeout after ${timeoutMs}ms` });
    }, timeoutMs);

    request.on('response', (response) => {
      response.on('data', (chunk) => {
        received += chunk.length;
        if (received > maxBytes) {
          settle({ data: null, error: `Response larger than ${maxBytes} bytes` });
          try {
            request.abort();
          } catch {
            // already settling
          }
          return;
        }
        data += chunk.toString();
      });
      response.on('end', () => {
        if (response.statusCode === 200) {
          settle({ data, error: null, statusCode: response.statusCode });
        } else {
          settle({
            data: data || null,
            error: `HTTP ${response.statusCode}`,
            statusCode: response.statusCode,
          });
        }
      });
    });

    request.on('error', (error) => {
      settle({ data: null, error: error.message });
    });

    if (opts.body !== undefined) request.write(opts.body);
    request.end();
  });
}

let navigraphSessionInstance: NavigraphSession | null = null;

/** The pilot's Navigraph sign-in. Every call goes through the relay, which holds the secret. */
function navigraphSession(): NavigraphSession {
  // A local `wrangler dev` relay can stand in while developing; a release always uses ours.
  const relay = (!app.isPackaged && process.env.XD_NAVIGRAPH_RELAY) || NAVIGRAPH_RELAY_URL;
  navigraphSessionInstance ??= new NavigraphSession({
    file: path.join(app.getPath('userData'), 'navigraph-session.json'),
    post: (route, fields) =>
      proxyFetch(`${relay}${route}`, {
        body: new URLSearchParams(fields).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeoutMs: 15_000,
        maxBytes: 64 * 1024,
        // 400 is the answer to every poll until the pilot approves; the session logs the rest.
        quietStatuses: [400],
      }),
    onChange: (status) => broadcast('navigraph:statusChanged', status),
  });
  return navigraphSessionInstance;
}

async function proxyDownload(
  url: string,
  opts: { timeoutMs?: number } = {}
): Promise<{ data: Buffer | null; error: string | null; statusCode?: number }> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_PROXY_FETCH_TIMEOUT_MS;
  const startedAt = Date.now();

  return new Promise((resolve) => {
    const request = net.request(url);
    request.setHeader('User-Agent', `X-Dispatch/${app.getVersion()}`);
    const chunks: Buffer[] = [];
    let settled = false;

    const settle = (result: { data: Buffer | null; error: string | null; statusCode?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      if (result.error) {
        logger.main.warn(`proxyDownload ${url} failed in ${elapsed}ms: ${result.error}`);
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        request.abort();
      } catch {
        // request may already be settling
      }
      settle({ data: null, error: `Timeout after ${timeoutMs}ms` });
    }, timeoutMs);

    request.on('response', (response) => {
      const statusCode = response.statusCode;
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        if (statusCode >= 200 && statusCode < 300) {
          settle({ data: Buffer.concat(chunks), error: null, statusCode });
        } else {
          settle({ data: null, error: `HTTP ${statusCode}`, statusCode });
        }
      });
      response.on('error', (err: Error) => settle({ data: null, error: err.message, statusCode }));
    });

    request.on('error', (err: Error) => settle({ data: null, error: err.message }));
    request.end();
  });
}

let flightStripWindow: BrowserWindow | null = null;
/** From the Flight Strip settings; defaults until the main window's first push. */
let flightStripOptions: FlightStripWindowOptions = DEFAULT_FLIGHT_STRIP_WINDOW_OPTIONS;
/** The pointer is on the lock grip, so a locked strip takes clicks for now. */
let flightStripCapture = false;
const FLIGHT_STRIP_MIN_SIZE = { width: 260, height: 40 };
/** The strip size the window was last fitted to; null until the new window reports one. */
let flightStripContent: Size | null = null;
/** The planned taxi routes, as the main window last sent them; the strip window follows these. */
let flightStripGuidance: GuidanceRoutes = NO_GUIDANCE_ROUTES;

/**
 * While the strip is locked, main watches the cursor itself and lets the window take
 * clicks only while it is on the grip. Waiting for forwarded mouse moves instead let
 * the first click on the lock pass through whenever Windows did not forward one.
 */
let flightStripCaptureWatch: ReturnType<typeof setInterval> | null = null;
/** The button areas in the strip window's content area, as the strip last reported them. */
let flightStripGrip: FlightStripGripRect[] = [];
const FLIGHT_STRIP_CAPTURE_POLL_MS = 50;
/** Where the window and the cursor were when the pilot began dragging the strip. */
let flightStripDrag: { bounds: ScreenRect; cursor: ScreenPoint } | null = null;

function setFlightStripCapture(capture: boolean): void {
  if (flightStripCapture === capture) return;
  flightStripCapture = capture;
  if (!isFlightStripWindowOpen()) return;
  applyFlightStripMouse(flightStripWindow!, flightStripOptions, {
    capture,
    platform: process.platform,
  });
}

/** Runs the cursor watch exactly while an open strip is locked. */
function syncFlightStripCaptureWatch(): void {
  const watch = isFlightStripWindowOpen() && flightStripOptions.locked;
  if (!watch) {
    if (flightStripCaptureWatch) clearInterval(flightStripCaptureWatch);
    flightStripCaptureWatch = null;
    flightStripCapture = false;
    return;
  }
  if (flightStripCaptureWatch) return;
  flightStripCaptureWatch = setInterval(() => {
    if (!isFlightStripWindowOpen()) return syncFlightStripCaptureWatch();
    const content = flightStripWindow!.getContentBounds();
    setFlightStripCapture(cursorOnGrip(screen.getCursorScreenPoint(), content, flightStripGrip));
  }, FLIGHT_STRIP_CAPTURE_POLL_MS);
}

function applyFlightStripOptions(): void {
  syncFlightStripCaptureWatch();
  if (!isFlightStripWindowOpen()) return;
  applyFlightStripWindowOptions(flightStripWindow!, flightStripOptions, {
    capture: flightStripCapture,
    platform: process.platform,
  });
  flightStripWindow!.webContents.send('app:flightStripWindowOptions', flightStripOptions);
}

/** How long X-Plane can be gone before the strip hides: rides out a reconnect, not a quit. */
const FLIGHT_STRIP_SIM_GRACE_MS = 2000;
/** Hides the open strip while X-Plane is gone; one per strip window. */
let flightStripSimPresence: SimPresence | null = null;

/** The same button closes it again; a strip hidden while X-Plane is gone comes back instead. */
function toggleFlightStripWindow(): void {
  if (isFlightStripWindowOpen() && flightStripWindow!.isVisible()) flightStripWindow!.close();
  else openFlightStripWindow();
}

function closeFlightStripWindow(): void {
  if (isFlightStripWindowOpen()) flightStripWindow!.close();
}

/**
 * A small frameless window with only the flight strip, kept above the simulator.
 * Not owned by the main window, so minimizing X-Dispatch leaves it on screen;
 * closing X-Dispatch closes it too. Hides while X-Plane is gone, see `createSimPresence`.
 */
function openFlightStripWindow(): void {
  if (isFlightStripWindowOpen()) {
    // Hidden because X-Plane quit: the pilot asked for it, so it stays up from here.
    if (!flightStripWindow!.isVisible()) {
      flightStripSimPresence?.shownByPilot();
      flightStripWindow!.show();
    }
    return;
  }
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(__dirname, '..', '..', 'assets', 'icon.png');
  const windowState = windowStateKeeper({
    file: 'flight-strip-window.json',
    defaultWidth: 1000,
    defaultHeight: 120,
  });
  const win = new BrowserWindow({
    title: `${app.getName()} flight strip`,
    x: windowState.x,
    y: windowState.y,
    width: windowState.width,
    height: windowState.height,
    minWidth: FLIGHT_STRIP_MIN_SIZE.width,
    minHeight: FLIGHT_STRIP_MIN_SIZE.height,
    // A double-click on the drag area would otherwise maximize it into a screen of empty bars.
    maximizable: false,
    fullscreenable: false,
    // The simulator has focus, so the first click on the lock would only focus the strip.
    acceptFirstMouse: true,
    frame: false,
    autoHideMenuBar: true,
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  windowState.manage(win);
  // Older versions could save a maximized strip window; it never comes back that way.
  if (win.isMaximized()) win.unmaximize();
  // A position saved off the top or bottom of the screen comes back in reach.
  const restored = win.getBounds();
  win.setBounds(clampStripBounds(restored, screen.getDisplayMatching(restored).workArea));
  flightStripWindow = win;
  flightStripCapture = false;
  flightStripContent = null;
  flightStripSimPresence = createSimPresence({
    graceMs: FLIGHT_STRIP_SIM_GRACE_MS,
    hide: () => {
      if (!win.isDestroyed()) win.hide();
    },
    // Inactive, so the strip coming back never takes focus from the simulator.
    show: () => {
      if (win.isDestroyed()) return;
      win.showInactive();
      applyFlightStripOptions();
    },
  });
  applyFlightStripOptions();
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Another topmost window (the sim going fullscreen) can push it down; take the top back.
  win.on('blur', () => {
    if (win.isDestroyed() || !flightStripOptions.alwaysOnTop) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  });
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(`${MAIN_WINDOW_VITE_DEV_SERVER_URL}?view=flight-strip`);
  } else {
    win.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`), {
      query: { view: 'flight-strip' },
    });
  }
  win.on('closed', () => {
    if (flightStripWindow === win) {
      flightStripWindow = null;
      flightStripGrip = [];
      flightStripDrag = null;
      syncFlightStripCaptureWatch();
      flightStripSimPresence?.dispose();
      flightStripSimPresence = null;
    }
    broadcast('app:flightStripWindowOpen', false);
  });
  broadcast('app:flightStripWindowOpen', true);
}

function isFlightStripWindowOpen(): boolean {
  return !!flightStripWindow && !flightStripWindow.isDestroyed();
}

/** Window Controls Overlay (Windows, Linux): colours match the renderer's title bar. */
const TITLE_BAR_OVERLAY = {
  color: '#06090D',
  symbolColor: '#FFFFFF',
  /** The OS controls dim with the rest of the bar when the window is inactive. */
  symbolColorInactive: '#7C8594',
  height: 36,
} as const;

function createWindow(): BrowserWindow {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(__dirname, '..', '..', 'assets', 'icon.png');

  const windowState = windowStateKeeper({
    defaultWidth: 1200,
    defaultHeight: 800,
  });

  const isMac = process.platform === 'darwin';
  const window = new BrowserWindow({
    title: `${app.getName()} v${app.getVersion()} — [${getActiveInstallationName()}]`,
    x: windowState.x,
    y: windowState.y,
    width: windowState.width,
    height: windowState.height,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#06090D',
    icon: iconPath,
    // A click on an inactive window acts at once instead of only focusing it.
    acceptFirstMouse: true,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? {}
      : {
          titleBarOverlay: {
            color: TITLE_BAR_OVERLAY.color,
            symbolColor: TITLE_BAR_OVERLAY.symbolColor,
            height: TITLE_BAR_OVERLAY.height,
          },
        }),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  window.on('page-title-updated', (e) => e.preventDefault());

  window.webContents.on('console-message', (details) => {
    if (app.isPackaged && details.level !== 'error' && details.level !== 'warning') return;

    const source = details.sourceId ? ` (${details.sourceId}:${details.lineNumber})` : '';
    const message = `[Renderer Console] ${details.message}${source}`;

    // eslint-disable-next-line no-restricted-syntax -- log mirror; the renderer's Sentry owns its errors
    if (details.level === 'error') logger.error(message);
    else if (details.level === 'warning') logger.warn(message);
    else if (details.level === 'debug') logger.debug(message);
    else logger.info(message);
  });

  if (!app.isPackaged) {
    // titleBarStyle 'hidden' leaves the window without a native menu bar, so the default
    // menu's DevTools accelerators never reach it.
    window.webContents.on('before-input-event', (_event, input) => {
      if (input.type !== 'keyDown') return;
      const isDevToolsKey =
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i');
      if (isDevToolsKey) {
        window.webContents.toggleDevTools();
      }
    });
  }

  // Right-click on a text field or on selected text. The app's own context menus cancel
  // the event in the page, so this never opens over one of them.
  window.webContents.on('context-menu', (_event, params) => {
    const template = buildTextContextMenu(params, nativeLabels.menu);
    if (!app.isPackaged && window.webContents.isDevToolsOpened()) {
      if (template.length > 0) template.push({ type: 'separator' });
      template.push({
        label: 'Inspect element',
        click: () => window.webContents.inspectElement(params.x, params.y),
      });
    }
    if (template.length > 0) Menu.buildFromTemplate(template).popup({ window });
  });

  windowState.manage(window);
  window.once('ready-to-show', () => window.show());

  // macOS: closing the window keeps the app in the Dock, like every single-window
  // Mac app; the next Dock click shows the same window with its state intact.
  window.on('close', (event) => {
    // Windows and Linux quit with the window. The session ends here, before the
    // renderer unloads, so what it reports then (an open planner, an open Launch
    // dialog) is kept for the next launch instead of queued in a client the quit
    // is about to drop. On macOS the quit itself ends the session first.
    // Windows, when the pilot asked for it: the window hides and the app stays in the tray.
    if (tray && !isQuitting) {
      event.preventDefault();
      window.hide();
      return;
    }
    if (!isMac) analytics.endSession();
    if (!isMac || isQuitting || !desktopPrefs.keepRunningOnClose) return;
    event.preventDefault();
    if (window.isFullScreen()) {
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
    } else {
      window.hide();
    }
  });

  // A strip left open would keep the app running with no main window, holding the
  // single-instance lock so the next launch shows nothing.
  window.on('closed', () => closeFlightStripWindow());

  // Native sheets (the crash dialog) attach below the custom title bar, not over it.
  if (isMac) window.setSheetOffset(TITLE_BAR_OVERLAY.height);

  // The renderer dims its title bar like a native window; the OS controls follow.
  const sendWindowFocus = (focused: boolean) => {
    if (window.isDestroyed()) return;
    window.webContents.send('app:windowFocus', focused);
    if (process.platform === 'win32') {
      window.setTitleBarOverlay({
        symbolColor: focused
          ? TITLE_BAR_OVERLAY.symbolColor
          : TITLE_BAR_OVERLAY.symbolColorInactive,
      });
    }
  };
  window.on('focus', () => {
    if (!isMac) window.flashFrame(false);
    sendWindowFocus(true);
  });
  window.on('blur', () => sendWindowFocus(false));

  // Full screen hides the traffic lights and the OS controls; the title bar follows.
  window.on('enter-full-screen', () => window.webContents.send('app:fullScreen', true));
  window.on('leave-full-screen', () => window.webContents.send('app:fullScreen', false));

  // A reload (crash recovery, dev HMR) drops the renderer's listeners: hold
  // app actions again until the new page drains the queue.
  window.webContents.on('did-start-loading', () => pendingAppActions.reset());
  // A window that is gone drains nothing: its successor must ask for what was held.
  window.on('closed', () => pendingAppActions.reset());

  // A page that never arrives shows the user nothing; the log has to say what happened.
  // -3 is a load the app itself cancelled.
  window.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      logger.main.error(
        'Main window failed to load',
        new Error(`code=${errorCode} ${errorDescription} url=${validatedURL}`)
      );
    }
  );
  window.on('unresponsive', () => {
    logger.main.warn('Main window is not responding');
    void askAboutUnresponsiveWindow(window);
  });
  window.on('responsive', () => logger.main.info('Main window is responding again'));

  // Every shortcut is a menu accelerator (lib/nativeShell/appMenu): one list, every OS.
  // Page zoom keys reach the Interface Zoom setting through the View menu.

  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) event.preventDefault();
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    window.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }

  return window;
}

/** X_DISPATCH_DOWNLOADS_URL points a test install at a local download host. */
const DOWNLOADS_BASE_URL = process.env.X_DISPATCH_DOWNLOADS_URL || 'https://dl.x-dispatch.app';
const LATEST_STABLE_URL = `${DOWNLOADS_BASE_URL}/latest.json`;
const LATEST_BETA_URL = `${DOWNLOADS_BASE_URL}/latest-rc.json`;
const UPDATE_RETRY_MS = 10 * 60_000;
const UPDATE_INTERVAL_MS = 4 * 60 * 60_000;
const UPDATE_FIRST_CHECK_DELAY_MS = 5_000;
const UPDATE_FEED = `${DOWNLOADS_BASE_URL}/updates`;
/** Generous enough for the full package on a slow line; without it a stalled download never ends. */
const UPDATE_DOWNLOAD_TIMEOUT_MS = 60 * 60_000;

/** Velopack's requests name the app like every other request to the download host. */
function updateSource(): HttpSource {
  return new HttpSource(UPDATE_FEED, {
    Headers: [{ Name: 'User-Agent', Value: `X-Dispatch/${app.getVersion()}` }],
    TimeoutMilliseconds: UPDATE_DOWNLOAD_TIMEOUT_MS,
  });
}

/**
 * Null when this copy was not installed by Velopack (dev, a bare package, an old
 * Squirrel install, a Mac app from the Forge dmg): those get a download notice.
 */
function createUpdateManager(): UpdateManager | null {
  if (!app.isPackaged) return null;
  try {
    const manager = new UpdateManager(updateSource());
    manager.getCurrentVersion();
    return manager;
  } catch (err) {
    logger.main.info(`Updates by download notice: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

let updateManager = createUpdateManager();
const updateStatus = createUpdateStatusStore({ managed: updateManager !== null });
let downloadedUpdate: UpdateInfo | null = null;
let applyingUpdate = false;
let restartAfterUpdate = false;
updateStatus.subscribe((status) => broadcast('app:updateStatus', status));
let loggedInstall = updateStatus.get().install;
updateStatus.subscribe(({ install, installVersion }) => {
  if (install === loggedInstall) return;
  loggedInstall = install;
  logger.main.info(`[AutoUpdate] ${install}${installVersion ? ` ${installVersion}` : ''}`);
});

function updateChannelFile(): string {
  return path.join(app.getPath('userData'), 'update-channel.json');
}

function loadBetaEnabled(): boolean {
  let saved: unknown;
  try {
    saved = JSON.parse(fs.readFileSync(updateChannelFile(), 'utf-8'));
  } catch {
    saved = undefined;
  }
  return initialBetaChoice(saved, app.getVersion());
}

function saveBetaEnabled(beta: boolean): void {
  try {
    fs.writeFileSync(updateChannelFile(), JSON.stringify({ beta }));
  } catch (err) {
    logger.main.warn('Could not save the update channel', err);
  }
}

let betaEnabled = loadBetaEnabled();
let latestStable: ManifestVersion;
let latestBeta: ManifestVersion;
/** Feed settings the current UpdateManager was built with. */
let updateFeed = { channel: '', allowDowngrade: false };

const installKind = detectInstallKind({
  isPackaged: app.isPackaged,
  velopack: updateManager !== null,
  platform: process.platform,
  squirrelUpdaterExists: fs.existsSync(path.resolve(process.execPath, '..', '..', 'Update.exe')),
  appImage: process.env.APPIMAGE,
});
setAnalyticsUpdateContext(() => ({
  install_kind: installKind,
  update_channel: updateFeed.channel || null,
  beta_enabled: betaEnabled,
}));

async function readReleaseVersion(url: string, channel: 'stable' | 'rc'): Promise<ManifestVersion> {
  const result = await proxyFetch(url, { timeoutMs: 8_000 });
  if (result.statusCode === 404) return null;
  if (!result.data || result.error) return undefined;
  const version = parseReleaseVersion(result.data, channel);
  if (!version) logger.main.warn(`Update check: ${url} is not a ${channel} release manifest`);
  return version ?? undefined;
}

function discardDownloadedUpdate(): void {
  downloadedUpdate = null;
  if (updateStatus.get().install === 'ready') {
    updateStatus.patch({ install: 'idle', installVersion: null });
  }
}

/** Follows the beta choice: ends a beta run the full release caught up with, picks the feed. */
function applyUpdateChannel(): void {
  const plan = planUpdateChannel({
    installed: app.getVersion(),
    latestStable,
    latestBeta,
    betaEnabled,
  });
  if (plan.betaEnabled !== betaEnabled) {
    if (!plan.betaEnabled) analytics.track('beta_ended', {});
    betaEnabled = plan.betaEnabled;
    saveBetaEnabled(betaEnabled);
  }
  updateStatus.patch({
    betaAvailable: plan.betaAvailable,
    betaEnabled: plan.betaEnabled,
    latestBetaVersion: typeof latestBeta === 'string' ? latestBeta : null,
  });
  if (!updateManager) return;
  const channel = updateChannel(process.platform, process.arch, plan.rc);
  if (channel === updateFeed.channel && plan.allowDowngrade === updateFeed.allowDowngrade) return;
  logger.main.info(
    `[AutoUpdate] feed ${channel}${plan.allowDowngrade ? ' (back to the full release)' : ''}`
  );
  updateManager = new UpdateManager(updateSource(), {
    ExplicitChannel: channel,
    AllowVersionDowngrade: plan.allowDowngrade,
    MaximumDeltasBeforeFallback: 10,
  });
  // A download from the other feed is not what the user asked for any more.
  if (updateFeed.channel) discardDownloadedUpdate();
  updateFeed = { channel, allowDowngrade: plan.allowDowngrade };
}

async function refreshLatestVersion(): Promise<void> {
  [latestStable, latestBeta] = await Promise.all([
    readReleaseVersion(LATEST_STABLE_URL, 'stable'),
    readReleaseVersion(LATEST_BETA_URL, 'rc'),
  ]);
  if (typeof latestStable === 'string') updateStatus.patch({ latestVersion: latestStable });
  applyUpdateChannel();
}

async function checkForUpdatesNow() {
  await refreshLatestVersion();
  startManagedUpdateCheck();
  return updateStatus.get();
}

/**
 * Hands a downloaded update to Velopack's updater. Called from will-quit, after
 * before-quit has closed the database and ended the session: the updater cannot
 * wait on this process (Access is denied), so it applies at once and stops
 * whatever is still running.
 */
function applyDownloadedUpdate(): void {
  if (applyingUpdate || !updateManager || !downloadedUpdate) return;
  applyingUpdate = true;
  updateManager.waitExitThenApplyUpdate(downloadedUpdate, true, restartAfterUpdate);
}

let updateRetryTimer: NodeJS.Timeout | null = null;
const reportedUpdateFailures = new Set<string>();
let updateInterval: NodeJS.Timeout | null = null;

function startManagedUpdateCheck(): void {
  const { install } = updateStatus.get();
  if (!updateManager || !updateInterval) return;
  if (install === 'checking' || install === 'downloading' || install === 'ready') return;
  if (updateRetryTimer) {
    clearTimeout(updateRetryTimer);
    updateRetryTimer = null;
  }
  void downloadUpdate(updateManager);
}

async function downloadUpdate(manager: UpdateManager): Promise<void> {
  updateStatus.patch({ install: 'checking', error: null });
  let stage: 'check' | 'download' = 'check';
  try {
    const update = await manager.checkForUpdatesAsync();
    if (!update) {
      updateStatus.patch({ install: 'up-to-date' });
      return;
    }
    updateStatus.patch({ install: 'downloading' });
    analytics.track('update_found', { method: 'auto' });
    stage = 'download';
    await manager.downloadUpdateAsync(update);
    // The beta choice changed while it downloaded: check again on the new feed.
    if (manager !== updateManager) {
      updateStatus.patch({ install: 'idle' });
      startManagedUpdateCheck();
      return;
    }
    downloadedUpdate = update;
    updateStatus.patch({ install: 'ready', installVersion: update.TargetFullRelease.Version });
    analytics.track('update_downloaded', {
      ...downloadedUpdateFacts(update),
      downgrade: update.IsDowngrade,
    });
    requestAttention();
  } catch (err) {
    const message = errorMessage(err);
    updateStatus.patch({ install: 'error', error: message });
    const reason = updateFailureReason(message);
    // A dropped connection or a captive portal is the user's network, not a
    // defect: logged, not filed. Anything else still goes to Sentry.
    if (reason === 'network') logger.main.warn(`[AutoUpdate] ${message}`);
    else logger.main.error(`[AutoUpdate] ${message}`, err);
    // Retries come every 10 minutes; one report per kind of failure per session is enough.
    if (!reportedUpdateFailures.has(`${stage}:${reason}`)) {
      reportedUpdateFailures.add(`${stage}:${reason}`);
      analytics.track('update_failed', { stage, reason });
    }
    // One failed check at startup should not cost the user the whole 4 hour interval.
    updateRetryTimer ??= setTimeout(() => {
      updateRetryTimer = null;
      startManagedUpdateCheck();
    }, UPDATE_RETRY_MS);
  }
}

function initAutoUpdater(): void {
  if (updateInterval) return;
  // Frequent polling only adds load on the download host.
  updateInterval = setInterval(() => void checkForUpdatesNow(), UPDATE_INTERVAL_MS);
  logger.main.info(`Auto-updater initialized (${UPDATE_FEED})`);
  // An update that is ready but was not restarted for is applied as the app quits.
  app.on('will-quit', applyDownloadedUpdate);
}

/** How long after start the FAA's helicopter procedures are fetched, when the cycle's are not kept. */
const FAA_COPTER_START_DELAY_MS = 10_000;

function registerIpcHandlers() {
  onVatsimSectorDataUpdated(() => {
    broadcast('vatsim-sectors:updated');
  });

  // The FAA's chart list is about 16 MB: a slow line needs well over the default timeout.
  configureFaaChartDownload({
    fetchText: (url) => proxyFetch(url, { timeoutMs: 180_000, maxBytes: 64 * 1024 * 1024 }),
    cachePath: getFaaChartCachePath(),
    isEnabled: getFaaChartDownload,
  });
  onFaaChartsUpdated(() => broadcast('nav:faaChartsUpdated'));
  // The FAA's coded procedures, for the helicopter procedures X-Plane's data lacks: a 9 MB
  // archive, asked for only at an airport with a COPTER chart. The window reloads its
  // procedures on the same signal as for the chart list.
  configureFaaCopterDownload({
    download: (url) => proxyDownload(url, { timeoutMs: 180_000 }),
    cachePath: getFaaCopterCachePath(),
    isEnabled: getFaaChartDownload,
  });
  onFaaCopterUpdated(() => broadcast('nav:faaChartsUpdated'));
  configureFaaChartPdf({
    download: (url) => proxyDownload(url, { timeoutMs: 60_000 }),
    cacheDir: getFaaChartPdfCachePath(),
  });

  handle('app:isSetupComplete', () => isSetupComplete());
  handle('app:getVersion', () => app.getVersion());
  handle('app:getThirdPartyNotices', async () => {
    // Generated at build time by scripts/generate-third-party-notices.mjs into assets/licenses.
    const file = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'licenses', 'third-party-notices.json')
      : path.join(__dirname, '..', '..', 'assets', 'licenses', 'third-party-notices.json');
    try {
      return JSON.parse(await fs.promises.readFile(file, 'utf8')) as unknown;
    } catch (error) {
      logger.main.warn('Third-party notices unavailable', error);
      return { entries: [] };
    }
  });
  handle('app:getUpdateStatus', () => updateStatus.get());
  handle('app:checkForUpdates', () => checkForUpdatesNow());
  on('app:setNativeLabels', (event, labels: unknown) => {
    // Only the desktop window speaks for the menu's language.
    if (!isFromMainWindow(event)) return;
    nativeLabels = parseNativeLabels(labels);
    refreshRecentsMenus();
    refreshTray();
  });
  on('app:setMenuChecks', (event, checks: unknown) => {
    if (!isFromMainWindow(event)) return;
    menuChecks = parseMenuChecks(checks);
    const menu = Menu.getApplicationMenu();
    for (const [id, checked] of Object.entries(menuChecks)) {
      const item = menu?.getMenuItemById(id);
      if (item) item.checked = checked;
    }
  });
  on('app:setDesktopPrefs', (event, prefs: unknown) => {
    if (!isFromMainWindow(event)) return;
    desktopPrefs = parseDesktopPrefs(prefs);
    refreshRecentsMenus();
    refreshTray();
  });
  on('app:setDiscordPresence', (event, request: unknown) => {
    if (!isFromMainWindow(event)) return;
    // Test runs never show on the developer's profile.
    if (process.env.E2E_USER_DATA_DIR) return;
    discordPresence.set(parsePresenceRequest(request));
  });
  on('app:requestAttention', (event) => {
    if (!isFromMainWindow(event)) return;
    requestAttention();
  });
  on('app:airportOpened', (event, icao: unknown, name: unknown) => {
    if (!isFromMainWindow(event)) return;
    if (typeof icao !== 'string' || !isValidICAO(icao)) return;
    recordRecentAirport(icao.toUpperCase(), typeof name === 'string' ? name.slice(0, 80) : '');
  });
  on('app:setBetaUpdates', (event, enabled: unknown) => {
    if (!isFromMainWindow(event)) return;
    if (typeof enabled !== 'boolean' || (enabled && !updateStatus.get().betaAvailable)) return;
    analytics.track('beta_toggled', { enabled });
    betaEnabled = enabled;
    saveBetaEnabled(enabled);
    applyUpdateChannel();
    startManagedUpdateCheck();
  });
  handle('app:installUpdate', () => {
    if (updateStatus.get().install !== 'ready' || !downloadedUpdate) return false;
    restartAfterUpdate = true;
    app.quit();
    return true;
  });
  handle('app:openFlightStripWindow', () => toggleFlightStripWindow());
  handle('app:showFlightStripWindow', () => openFlightStripWindow());
  handle('app:isFlightStripWindowOpen', () => isFlightStripWindowOpen());
  handle('app:getFlightStripWindowOptions', () => flightStripOptions);
  on('app:setFlightStripWindowOptions', (event, options: unknown) => {
    // The main window owns the settings; the strip only asks for a change.
    if (!isFromMainWindow(event)) return;
    flightStripOptions = parseFlightStripWindowOptions(options);
    applyFlightStripOptions();
  });
  handle('app:getFlightStripGuidance', () => flightStripGuidance);
  on('app:setFlightStripGuidance', (event, routes: unknown) => {
    // The main window plans the routes; the strip window only follows them.
    if (!isFromMainWindow(event)) return;
    flightStripGuidance = parseGuidanceRoutes(routes);
    if (isFlightStripWindowOpen()) {
      flightStripWindow!.webContents.send('app:flightStripGuidance', flightStripGuidance);
    }
  });
  on('app:setFlightStripGrip', (event, grip: unknown) => {
    if (!isFlightStripWindowOpen() || event.sender !== flightStripWindow!.webContents) return;
    const zoom = event.sender.getZoomFactor();
    flightStripGrip = parseGripRects(grip).map((rect) => gripRectToScreen(rect, zoom));
  });
  on('app:setFlightStripContentSize', (event, size: unknown) => {
    if (!isFlightStripWindowOpen() || event.sender !== flightStripWindow!.webContents) return;
    const content = parseContentSize(size);
    if (!content) return;
    // The window takes the strip's shape, so resizing scales the strip without empty bars.
    const win = flightStripWindow!;
    const [width, height] = win.getContentSize();
    const next = fitWindowToContent(
      { width: width!, height: height! },
      flightStripContent ?? content,
      content,
      FLIGHT_STRIP_MIN_SIZE
    );
    flightStripContent = content;
    win.setAspectRatio(content.width / content.height);
    win.setContentSize(next.width, next.height);
  });
  // The strip is dragged from the page, so main moves the window after the cursor.
  on('app:dragFlightStrip', (event, input: unknown) => {
    if (!isFlightStripWindowOpen() || event.sender !== flightStripWindow!.webContents) return;
    const phase = parseStripDragPhase(input);
    const win = flightStripWindow!;
    const cursor = screen.getCursorScreenPoint();
    if (phase === 'start' && !flightStripOptions.locked) {
      flightStripDrag = { bounds: win.getBounds(), cursor };
    } else if (phase === 'move' && flightStripDrag) {
      win.setBounds(
        draggedStripBounds(
          flightStripDrag.bounds,
          flightStripDrag.cursor,
          cursor,
          screen.getDisplayNearestPoint(cursor).workArea
        )
      );
    } else if (phase === 'end') {
      flightStripDrag = null;
    }
  });
  on('app:toggleFlightStripLock', (event) => {
    if (!isFlightStripWindowOpen() || event.sender !== flightStripWindow!.webContents) return;
    runMenuCommand('flightStripLock');
  });
  handle('app:getCliFlags', () => getCliFlags());
  handle('app:getProcessMemory', () => {
    const mem = process.memoryUsage();
    return {
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
    };
  });
  // The renderer takes whatever links arrived before it listened, then gets pushes.
  handle('app:takePendingActions', () => pendingAppActions.drain());
  // Double-click on the title bar: what the user set in System Settings on macOS
  // (zoom, minimise or nothing), maximise elsewhere.
  handle('app:titleBarDoubleClick', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    const action =
      process.platform === 'darwin'
        ? systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string')
        : 'Maximize';
    if (action === 'None') return;
    if (action === 'Minimize') {
      win.minimize();
      return;
    }
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  handle('app:getAppMenu', () =>
    serializeMenu(Menu.getApplicationMenu() as unknown as { items: MenuItemLike[] } | null)
  );
  handle('app:clickMenuItem', (event, id: unknown) => {
    if (typeof id !== 'string') return;
    const item = Menu.getApplicationMenu()?.getMenuItemById(id);
    if (!item) return;
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    // Electron's runtime click runs the role first, then any custom handler.
    (item.click as unknown as (e: unknown, w?: BrowserWindow, wc?: Electron.WebContents) => void)(
      {},
      win,
      win?.webContents
    );
  });
  handle('app:closeWindow', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });
  handle('app:getWindowState', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return {
      focused: win?.isFocused() ?? true,
      fullScreen: win?.isFullScreen() ?? false,
    };
  });

  // A flight plan the user agreed to download from a link: https only, small, and
  // parsed by the renderer like a file it opened itself.
  handle('flightplan:fetchRemote', async (_, rawUrl: unknown) => {
    const url = typeof rawUrl === 'string' ? remoteFileUrlOf(rawUrl) : undefined;
    if (!url) return { content: null, fileName: null, error: 'invalid_url' };
    const result = await proxyFetch(url, { timeoutMs: 10_000, maxBytes: 1024 * 1024 });
    if (!result.data || result.error) {
      return { content: null, fileName: null, error: result.error ?? 'empty' };
    }
    const fileName = path.basename(new URL(url).pathname) || 'flightplan.fms';
    return { content: result.data, fileName, error: null };
  });

  // A .fms the OS handed to main; any other path is refused, whatever the renderer says.
  handle('flightplan:readFile', async (_, rawPath: unknown) => {
    if (typeof rawPath !== 'string' || !openableFiles.has(rawPath)) {
      return { content: null, fileName: null, error: 'not_allowed' };
    }
    try {
      const stat = await fs.promises.stat(rawPath);
      if (stat.size > 1024 * 1024) return { content: null, fileName: null, error: 'too_large' };
      const content = await fs.promises.readFile(rawPath, 'utf-8');
      return { content, fileName: path.basename(rawPath), error: null };
    } catch (err) {
      logger.main.warn(`Could not read flight plan file: ${String(err)}`);
      return { content: null, fileName: null, error: 'read_failed' };
    }
  });

  handle('app:getLogPath', () => getLogPath());
  handle('app:reportStartupFailure', (_, report: StartupFailureReport) => {
    // The renderer's own Sentry client starts after this point, so main reports for it.
    // One issue per host and stage; the error text stays as detail.
    Sentry.withScope((scope) => {
      scope.setFingerprint(['startup-failed', report.host, report.stage]);
      scope.setTag('startup.host', report.host);
      scope.setTag('startup.stage', report.stage);
      logger.main.error(
        `Renderer failed to start (${report.host}, ${report.stage})`,
        new Error(`${report.error}\n(ua=${report.userAgent})`)
      );
    });
  });
  handle('app:openLogFile', () => {
    const logPath = getLogPath();
    shell.openPath(logPath);
  });
  handle('app:openLogFolder', () => {
    const logPath = getLogPath();
    shell.showItemInFolder(logPath);
  });
  handle('app:getConfigPath', () => app.getPath('userData'));
  handle('app:openConfigFolder', () => {
    shell.openPath(app.getPath('userData'));
  });
  handle('app:openPath', async (_, p: string) => {
    if (typeof p !== 'string' || climbsOut(p) || p.length > 1000) {
      return;
    }
    // Folders open; files are only revealed, so this can never launch an executable.
    const stat = await fs.promises.stat(p).catch(() => null);
    if (!stat) return;
    if (stat.isDirectory()) {
      shell.openPath(p);
    } else {
      shell.showItemInFolder(p);
    }
  });
  handle('app:clipboardWrite', async (_, text: string) => {
    if (typeof text !== 'string') return;
    await clipboard.writeText(text);
  });
  handle('app:clipboardWriteImage', async (_, dataUrl: string) => {
    const prefix = 'data:image/png;base64,';
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) return false;
    const bytes = Buffer.from(dataUrl.slice(prefix.length), 'base64');
    if (bytes.length === 0) return false;
    try {
      const png = new Blob([bytes], { type: 'image/png' });
      await clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return true;
    } catch (error) {
      logger.main.warn('Clipboard image write failed', error);
      return false;
    }
  });
  handle('app:openExternal', (_, url: string) => {
    // Security: Only allow http/https URLs
    if (typeof url !== 'string' || url.length > 2000) {
      return { success: false, error: 'Invalid URL' };
    }
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        return { success: false, error: 'Only HTTP/HTTPS URLs are allowed' };
      }
      shell.openExternal(url);
      return { success: true };
    } catch {
      return { success: false, error: 'Invalid URL format' };
    }
  });
  handle('analytics:getConsent', (): AnalyticsConsentState => {
    const consent = getAnalyticsConsent();
    // E2E runs never see the prompt, so it can't block automated UI flows.
    return { consent, shouldPrompt: consent === null && !process.env.E2E_USER_DATA_DIR };
  });
  handle('analytics:setConsent', (_, granted: unknown) => {
    if (typeof granted !== 'boolean') return false;
    const success = setAnalyticsConsent(granted);
    if (success) {
      logger.main.info(`Usage analytics ${granted ? 'enabled' : 'disabled'} by user`);
      analytics.onConsentChanged(granted);
    }
    return success;
  });
  // Renderer input is untrusted: track() validates it against the allowlist.
  on('analytics:track', (event, name: unknown, properties: unknown) =>
    analytics.track(name, withStartupTiming(name, properties), {
      remote: (event as { remote?: boolean }).remote === true,
    })
  );
  // Shown once, to everyone, until acknowledged. Never in the e2e runs: it would cover the app.
  handle('app:getSimulationNotice', () => ({
    shouldShow: !getSimulationNoticeAcknowledged() && !process.env.E2E_USER_DATA_DIR,
  }));
  handle('app:acknowledgeSimulationNotice', () => acknowledgeSimulationNotice());
  handle('app:getSendCrashReports', () => getSendCrashReports());
  handle('app:getCrashReportId', () => getCrashReportId());
  handle('app:setSendCrashReports', (_, enabled: boolean) => {
    const success = setSendCrashReports(enabled);
    if (success) {
      logger.main.info(`Crash reporting ${enabled ? 'enabled' : 'disabled'} by user`);
    }
    return success;
  });
  handle('app:getLoadingStatus', async () => {
    await cacheChecked;
    return { xplanePath: dataManager.getXPlanePath(), status: dataManager.getStatus() };
  });

  handle('app:getXPlaneVersion', () => dataManager.getXPlaneVersion());

  handle('app:clearCache', () => {
    logger.main.info('Clearing cache via IPC');
    dataManager.clearCache();
    void session.defaultSession.clearCache();
    return { success: true };
  });

  // Debug: DB inspection (table list + paginated rows)
  handle('debug:dbTables', () => {
    const db = getSqlite();
    if (!db) return [];
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name"
      )
      .all() as { name: string }[];
    return tables.map(({ name }) => {
      const { count } = db.prepare(`SELECT COUNT(*) AS count FROM "${name}"`).get() as {
        count: number;
      };
      const columns = (
        db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; type: string }[]
      ).map((c) => ({ name: c.name, type: c.type }));
      return { name, rowCount: count, columns };
    });
  });

  /** Column names plus rows as arrays, the shape the debug panel renders. */
  function debugRows(stmt: StatementSync) {
    stmt.setReturnArrays(true);
    const rows = stmt.all();
    return { columns: stmt.columns().map((c) => c.name), rows };
  }

  handle('debug:dbQuery', (_, table: string, limit: number, offset: number) => {
    const db = getSqlite();
    if (!db) return { columns: [], rows: [] };
    // Validate table name to prevent SQL injection
    const known = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
      .get(table);
    if (!known) return { columns: [], rows: [] };
    return debugRows(
      db.prepare(`SELECT * FROM "${table}" LIMIT ${Number(limit)} OFFSET ${Number(offset)}`)
    );
  });

  handle('debug:dbExec', (_, sql: string) => {
    const db = getSqlite();
    if (!db) return { columns: [], rows: [], error: 'No database' };
    try {
      const stmt = db.prepare(sql);
      if (stmt.columns().length > 0) return debugRows(stmt);
      db.exec(sql);
      return { columns: [], rows: [] };
    } catch (err) {
      return { columns: [], rows: [], error: String(err) };
    }
  });

  /**
   * Build an i18n hint key for file access errors.
   * Returns undefined for unrecognized error codes.
   */
  function getFileErrorHintKey(error: unknown): string | undefined {
    const code = (error as NodeJS.ErrnoException).code;
    if (!code) return undefined;

    if (code === 'EPERM' || code === 'EACCES') {
      if (process.platform === 'darwin') return 'loading.hints.permissionMac';
      if (process.platform === 'win32') return 'loading.hints.permissionWindows';
      return 'loading.hints.permissionLinux';
    }

    if (code === 'EBUSY') return 'loading.hints.fileBusy';

    return undefined;
  }

  handle('app:startLoading', async () => {
    await cacheChecked;
    if (isLoading) {
      return { success: false, error: 'Loading already in progress' };
    }

    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) {
      sendLoadingProgress({
        step: 'config',
        status: 'error',
        messageKey: 'loading.pathNotConfigured',
        error: 'Please configure X-Plane path in settings',
      });
      return { success: false, error: 'X-Plane path not configured' };
    }

    isLoading = true;
    logger.data.info(`Loading data from: ${xplanePath}`);
    const startTime = Date.now();

    try {
      // Detect data sources first (Navigraph vs X-Plane default)
      dataManager.detectDataSources(xplanePath);

      // Detect X-Plane version concurrently with first data load
      const versionPromise = dataManager.detectAndStoreVersion(xplanePath).catch(() => {});

      await loadRequiredStartupData(dataManager, xplanePath, sendLoadingProgress);

      // Ensure version is stored before loading completes
      await versionPromise;

      // Load optional data types (non-blocking)
      await Promise.allSettled([
        dataManager.loadATCDataOnly(xplanePath),
        dataManager.loadHoldingPatternsOnly(xplanePath),
        dataManager.loadAirportMetadataOnly(xplanePath),
      ]);

      sendLoadingProgress({
        step: 'complete',
        status: 'complete',
        messageKey: 'loading.messages.complete',
      });
      logger.data.info(`Data loaded in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);

      isLoading = false;
      return { success: true, status: dataManager.getStatus() };
    } catch (error) {
      // A corrupt cache fails here on every launch (Sentry X-DISPATCH-6Q); rebuild it instead.
      if (recoverFromCorruption(error)) throw error;
      // Quitting closes the database under a load still running ("database is
      // not open", Sentry X-DISPATCH-6P); that is not a failed load.
      if (isQuitting) logger.data.warn('Data loading stopped by quit', error);
      else logger.data.error('Data loading failed', error);
      const hint = getFileErrorHintKey(error);
      sendLoadingProgress({
        step: 'error',
        status: 'error',
        messageKey: 'loading.messages.failed',
        error: (error as Error).message,
        hint,
      });
      isLoading = false;
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplane:getPath', () => dataManager.getXPlanePath());
  handle('xplane:setPath', (_, p: string) => {
    // Security: Validate path parameter
    if (typeof p !== 'string' || p.length === 0 || p.length > 1000) {
      logger.security.warn(`Invalid X-Plane path parameter: ${typeof p}`);
      throw new Error('Invalid path');
    }
    // Prevent obvious path traversal attempts
    if (climbsOut(p)) {
      logger.security.warn(`Blocked path traversal attempt in setPath: ${p}`);
      throw new Error('Invalid path');
    }
    return dataManager.setXPlanePath(p);
  });

  // Change X-Plane path and reload with clean state
  handle('xplane:changePath', (_, p: string) => {
    // Security: Validate path parameter
    if (typeof p !== 'string' || p.length === 0 || p.length > 1000) {
      logger.security.warn(`Invalid X-Plane path parameter: ${typeof p}`);
      return { success: false, errors: ['Invalid path'] };
    }
    if (climbsOut(p)) {
      logger.security.warn(`Blocked path traversal attempt in changePath: ${p}`);
      return { success: false, errors: ['Invalid path'] };
    }

    const validation = dataManager.validatePath(p);
    if (!validation.valid) {
      return { success: false, errors: validation.errors };
    }

    // Clear all cached data (in-memory + SQLite)
    dataManager.clear();

    const result = dataManager.setXPlanePath(p);
    if (!result.success) {
      return result;
    }

    logger.main.info(`X-Plane path changed to: ${p}, clearing data and reloading...`);

    // Reload the window to trigger fresh data load
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.reload();
    }

    return { success: true, errors: [] };
  });

  handle('xplane:validatePath', (_, p: string) => dataManager.validatePath(p));
  handle('xplane:detectInstallations', () => dataManager.detectInstallations());
  handle('xplane:browseForPath', async () => {
    logger.main.info('browseForPath: called');

    const configuredPath = dataManager.getXPlanePath();

    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      title: 'Select X-Plane Installation Folder',
      defaultPath: configuredPath ? path.dirname(configuredPath) : undefined,
    };

    try {
      let result: Electron.OpenDialogReturnValue;

      if (mainWindow && !mainWindow.isDestroyed()) {
        // Ensure window is focused before showing dialog (fixes macOS issues)
        if (!mainWindow.isFocused()) {
          logger.main.info('browseForPath: focusing window first');
          mainWindow.focus();
        }
        logger.main.info('browseForPath: opening dialog with parent window');
        result = await dialog.showOpenDialog(mainWindow, dialogOptions);
      } else {
        // Fallback: show dialog without parent window
        logger.main.info('browseForPath: opening dialog without parent window');
        result = await dialog.showOpenDialog(dialogOptions);
      }

      logger.main.info(
        `browseForPath: dialog result - canceled: ${result.canceled}, paths: ${result.filePaths.length}`
      );
      if (result.canceled || result.filePaths.length === 0) return null;
      const selectedPath = result.filePaths[0]!;
      logger.main.info(`browseForPath: selected path: ${selectedPath}`);
      const validation = dataManager.validatePath(selectedPath);
      return { path: selectedPath, valid: validation.valid, errors: validation.errors };
    } catch (err) {
      const errorMsg = errorMessage(err);
      logger.main.error(`browseForPath: dialog failed - ${errorMsg}`, err);
      throw new Error(`Failed to open folder picker: ${errorMsg}`, { cause: err });
    }
  });

  // --- Multi-installation management ---
  handle('xplane:getInstallations', () => getInstallations());
  handle('xplane:getActiveInstallation', () => getActiveInstallation());
  handle('xplane:addInstallation', (_, name: string, installPath: string) => {
    if (typeof name !== 'string' || name.length === 0 || name.length > 100) {
      throw new Error('Invalid installation name');
    }
    if (typeof installPath !== 'string' || installPath.length === 0 || installPath.length > 1000) {
      throw new Error('Invalid path');
    }
    const validation = dataManager.validatePath(installPath);
    if (!validation.valid) {
      return { success: false, errors: validation.errors };
    }
    const installation = addInstallation(name, installPath);
    return { success: true, installation };
  });
  handle('xplane:removeInstallation', (_, id: string) => {
    if (typeof id !== 'string') throw new Error('Invalid id');
    return removeInstallation(id);
  });
  handle('xplane:renameInstallation', (_, id: string, name: string) => {
    if (
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      name.length === 0 ||
      name.length > 100
    ) {
      throw new Error('Invalid parameters');
    }
    return renameInstallation(id, name);
  });
  handle('xplane:switchInstallation', (_, id: string) => {
    if (typeof id !== 'string') throw new Error('Invalid id');
    const success = setActiveInstallation(id);
    if (!success) return false;
    // Clear cached data and reload
    dataManager.clear();
    const installName = getActiveInstallationName();
    logger.main.info(`Switched to installation: ${installName}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setTitle(`${app.getName()} v${app.getVersion()} — ${installName}`);
      mainWindow.webContents.reload();
    }
    return true;
  });

  handle('get-airports', () => dataManager.getAllAirports());
  // A first launch after a nav data update rebuilds the procedure index in the
  // background; the renderer refetches the airport list when it lands.
  dataManager.onProcedureIndexReady = () => broadcast('airports-updated');
  handle('data:getDistinctCountries', () => dataManager.getDistinctCountries());

  handle('airport:resync-custom', async () => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return { synced: false, count: 0, diff: 0 };
    try {
      const result = await resyncCustomScenery(xplanePath);
      if (result.diff !== 0) {
        broadcast('airports-updated');
      }
      return { synced: true, ...result };
    } catch (err) {
      logger.main.error('Custom scenery resync failed', err);
      return { synced: false, count: 0, diff: 0 };
    }
  });
  /**
   * The request for an airport's buildings. X-Plane's own airports only, unless `addOns` also
   * takes one a Custom Scenery pack brings, read from that pack. Null when neither.
   */
  const ownBuildingsRequest = (
    icao: unknown,
    latitude: unknown,
    longitude: unknown,
    addOns = false
  ): AirportBuildingsRequest | null => {
    if (typeof icao !== 'string' || !isValidICAO(icao)) return null;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
    if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) return null;
    const xplanePath = dataManager.getXPlanePath();
    // Scenery tiles name an airport by its apt.dat header ID.
    const code = airportCodes().header(icao);
    if (!xplanePath) return null;
    // X-Plane's own buildings go when a Custom Scenery pack replaces the airport.
    const scenery = getAirportScenery(code);
    if (scenery.source === 'default') return { xplanePath, icao: code, latitude, longitude };
    if (addOns && scenery.source === 'custom' && scenery.pack) {
      return { xplanePath, icao: code, latitude, longitude, pack: scenery.pack };
    }
    return null;
  };
  // The ground a scenery tile paints over the terrain, which apt.dat does not list.
  handle('airport:getGround', async (_, icao: unknown, latitude: unknown, longitude: unknown) => {
    const airport = ownBuildingsRequest(icao, latitude, longitude, true);
    if (!airport) return null;
    const startedAt = Date.now();
    try {
      const ground = await airportGroundInWorker(airport).catch((err: unknown) => {
        logger.main.warn(`Airport ground worker failed: ${errorMessage(err)}`);
        return loadAirportGround(airport);
      });
      logger.main.debug(
        `Airport ground ${airport.icao}: ${ground.polygons.length} polygons, ${ground.lines.length} lines, ${ground.signs.length} sign sheets in ${Date.now() - startedAt}ms`
      );
      return sendLarge(ground);
    } catch (err) {
      logger.main.warn(`Airport ground ${airport.icao} failed: ${errorMessage(err)}`);
      return null;
    }
  });
  // A ground texture is the same for every airport, so each is read once.
  const surfaceTextures = new Map<string, Promise<DdsPixels | null>>();
  handle('airport:getSurfaceTexture', (_, name: unknown) => {
    const xplanePath = dataManager.getXPlanePath();
    if (typeof name !== 'string' || !xplanePath) return null;
    const key = `${xplanePath}\n${name}`;
    let texture = surfaceTextures.get(key);
    if (!texture) {
      texture = loadSurfaceTexture(xplanePath, name);
      surfaceTextures.set(key, texture);
    }
    return texture;
  });
  handle(
    'airport:getBuildingScene',
    async (_, icao: unknown, latitude: unknown, longitude: unknown) => {
      const airport = ownBuildingsRequest(icao, latitude, longitude, true);
      if (!airport) return null;
      const startedAt = Date.now();
      try {
        // Jet bridges are rows of the airport's apt.dat, which is already at hand here.
        const aptText = dataManager.getAirportData(airport.icao)?.data ?? '';
        const request = {
          ...airport,
          jetways: parseJetways(aptText),
          // So are its windsocks, beacon and PAPIs; its radio aids come from the nav data.
          fieldObjects: [
            ...parseFieldObjects(aptText),
            ...parseApproachLights(aptText),
            ...navaidFieldObjects(
              dataManager.getNavaidsInRadius(
                airport.latitude,
                airport.longitude,
                FIELD_NAVAID_REACH_NM,
                FIELD_NAVAID_TYPES
              )
            ),
          ],
        };
        const { scene, builtInMs } = await airportSceneInWorker(request).catch(
          async (err: unknown) => {
            logger.main.warn(`Airport scene worker failed: ${errorMessage(err)}`);
            return { scene: await loadAirportScene(request), builtInMs: null };
          }
        );
        logger.main.info(
          `Airport scene ${airport.icao}: ${scene?.triangles ?? 0} triangles, ${scene?.skipped ?? 0} pieces not built, ${Date.now() - startedAt}ms (${builtInMs ?? '-'}ms on the worker)`
        );
        const cut = scene?.texturesCut;
        if (cut && cut.smaller + cut.dropped > 0) {
          logger.main.warn(
            `Airport scene ${airport.icao}: textures over the budget, ${cut.smaller} halvings, ${cut.dropped} left out`
          );
        }
        return scene ? sendLarge(scene) : null;
      } catch (err) {
        logger.main.warn(`Airport scene ${airport.icao} failed: ${errorMessage(err)}`);
        return null;
      }
    }
  );
  // Where the pilot clients keep their aircraft models, looked up once for each X-Plane folder.
  // XD_CSL_DIR names one more folder, for trying packages that are not installed.
  const trafficRoots = new Map<string, Promise<string[]>>();
  const trafficModelFolders = (): Promise<string[]> | null => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return null;
    let roots = trafficRoots.get(xplanePath);
    if (!roots) {
      roots = trafficModelRoots(xplanePath, process.env.XD_CSL_DIR);
      trafficRoots.set(xplanePath, roots);
    }
    return roots;
  };
  let trafficModelsLogged = false;
  const trafficFallback = (reason: string) =>
    logger.main.warn(`Traffic models worker failed, reading in-process: ${reason}`);
  handle('traffic:matchModels', async (_, wanted: unknown) => {
    const roots = await trafficModelFolders();
    if (!roots || !Array.isArray(wanted) || wanted.length > 2000) return [];
    const asked: WantedModel[] = wanted.map((entry: unknown) => {
      const [type, airline] = Array.isArray(entry) ? (entry as unknown[]) : [];
      return [typeof type === 'string' ? type : '', typeof airline === 'string' ? airline : null];
    });
    try {
      const answer = await askTrafficModels(
        { kind: 'match', roots, wanted: asked },
        trafficFallback
      );
      if (answer.kind !== 'match') return [];
      if (!trafficModelsLogged) {
        trafficModelsLogged = true;
        logger.main.info(`Traffic models: ${answer.models} found in the pilot clients' folders`);
      }
      return answer.matches;
    } catch (err) {
      logger.main.warn(`Traffic model lookup failed: ${errorMessage(err)}`);
      return [];
    }
  });
  handle('traffic:getModel', async (_, key: unknown) => {
    const roots = await trafficModelFolders();
    if (!roots || typeof key !== 'string') return null;
    try {
      const answer = await askTrafficModels({ kind: 'model', roots, key }, trafficFallback);
      return answer.kind === 'model' && answer.model ? sendLarge(answer.model) : null;
    } catch (err) {
      logger.main.warn(`Traffic model ${key} failed: ${errorMessage(err)}`);
      return null;
    }
  });
  handle('get-airport-data', (_, icao: string) => {
    if (!isValidICAO(icao)) throw new Error('Invalid ICAO code');
    logger.main.info(`[User] Airport selected: ${icao.toUpperCase()}`);
    const airport = dataManager.getAirportData(icao);
    // The text names the airport by its header ID; `icao` is the code the app shows for it.
    return airport && { ...airport, icao: airportCodes().shown(airportCodes().header(icao)) };
  });

  handle('fetch-metar', async (_, icao: string) => {
    if (!isValidICAO(icao)) return { data: null, error: 'Invalid ICAO code' };
    return proxyFetch(
      `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao.toUpperCase())}&format=raw`
    );
  });

  handle('fetch-taf', async (_, icao: string) => {
    if (!isValidICAO(icao)) return { data: null, error: 'Invalid ICAO code' };
    return proxyFetch(
      `https://aviationweather.gov/api/data/taf?ids=${encodeURIComponent(icao.toUpperCase())}&format=raw`
    );
  });

  handle('fetch-gateway-releases', async () => {
    return proxyFetch('https://gateway.x-plane.com/apiv1/releases');
  });

  handle('fetch-gateway-release-packs', async (_, version: string) => {
    if (!/^\d+\.\d+(\.\d+)?$/.test(version)) return { data: null, error: 'Invalid version format' };
    return proxyFetch(`https://gateway.x-plane.com/apiv1/release/${encodeURIComponent(version)}`);
  });

  handle('fetch-gateway-airport', async (_, icao: string) => {
    if (!isValidICAO(icao)) return { data: null, error: 'Invalid ICAO code' };
    return proxyFetch(
      // The Scenery Gateway files an airport under its apt.dat header ID.
      `https://gateway.x-plane.com/apiv1/airport/${encodeURIComponent(airportCodes().header(icao))}`
    );
  });

  handle('fetch-gateway-scenery', async (_, sceneryId: number) => {
    if (!isValidSceneryId(sceneryId)) return { data: null, error: 'Invalid scenery ID' };
    return proxyFetch(`https://gateway.x-plane.com/apiv1/scenery/${sceneryId}`);
  });

  handle('fetch-vatsim-data', async () => {
    const result = await proxyFetch('https://data.vatsim.net/v3/vatsim-data.json');
    if (result.data) {
      try {
        return { data: JSON.parse(result.data), error: null };
      } catch {
        return { data: null, error: 'Failed to parse VATSIM data' };
      }
    }
    return result;
  });

  handle('fetch-ivao-data', async () => {
    const result = await proxyFetch('https://api.ivao.aero/v2/tracker/whazzup');
    if (result.data) {
      try {
        return { data: JSON.parse(result.data), error: null };
      } catch {
        return { data: null, error: 'Failed to parse IVAO data' };
      }
    }
    return result;
  });

  handle('fetch-vatsim-metar', async (_, icao: string) => {
    if (!isValidICAO(icao)) return { data: null, error: 'Invalid ICAO code' };
    const result = await proxyFetch(
      `https://metar.vatsim.net/${encodeURIComponent(icao.toUpperCase())}`
    );
    return result;
  });

  handle('fetch-vatsim-metars-all', async () => {
    return proxyFetch('https://metar.vatsim.net/metar.php?id=all');
  });

  handle('vatsim-sectors:getData', async () => {
    return getVatsimSectorData();
  });

  handle('vatsim-sectors:getStatus', async () => {
    return getVatsimSectorStatus();
  });

  handle('vatsim-sectors:refresh', async () => {
    return refreshVatsimSectorData();
  });

  handle('vatsim-sectors:clearCache', () => {
    return clearVatsimSectorData();
  });

  handle('nav:loadDatabase', async (_, xplanePath?: string) => {
    try {
      const status = await dataManager.loadAll(xplanePath || undefined);
      return { success: true, status };
    } catch (error) {
      logger.data.error('Manual nav database load failed', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('nav:getStatus', () => dataManager.getStatus());

  handle('nav:getVORsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getVORsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getNDBsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getNDBsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getDMEsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getDMEsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getILSInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getILSInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getGlideSlopesInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getGlideSlopesInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getMarkersInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getMarkersInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getILSComponentsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getILSComponentsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getApproachAidsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getApproachAidsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getApproachNavaidsByAirport', (_, airportIcao: string) => {
    if (!isValidICAO(airportIcao)) throw new Error('Invalid ICAO code');
    return dataManager.getApproachNavaidsByAirport(airportIcao.toUpperCase());
  });

  handle('nav:getApproachNavaidsByRunway', (_, airportIcao: string, runway: string) => {
    if (!isValidICAO(airportIcao)) throw new Error('Invalid ICAO code');
    if (!isValidRunway(runway)) throw new Error('Invalid runway identifier');
    return dataManager.getApproachNavaidsByRunway(airportIcao.toUpperCase(), runway.toUpperCase());
  });

  handle('nav:getWaypointsInRadius', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getWaypointsInRadius(c.lat, c.lon, c.radius);
  });

  handle('nav:getAirspacesNearPoint', (_, lat: number, lon: number, radiusNm: NauticalMiles) => {
    const c = validateCoordinates(lat, lon, radiusNm);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getAirspacesNearPoint(c.lat, c.lon, c.radius);
  });

  handle('nav:getAllAirspaces', () => dataManager.getAllAirspaces());

  // Airways are queried by name for flight plans (no more global display)
  handle('nav:getAirwaySegments', (_, airwayName: string) => {
    if (!airwayName || typeof airwayName !== 'string' || airwayName.length > 10) return [];
    return dataManager.getAirwaySegments(airwayName.toUpperCase());
  });

  handle('nav:searchNavaids', (_, query: string, limit = 20) => {
    if (!isValidSearchQuery(query)) return [];
    return dataManager.searchNavaids(query, Math.min(Math.max(1, limit), 100));
  });

  handle('nav:getAirportProcedures', (_, icao: string): ResolvedAirportProcedures | null => {
    if (!isValidICAO(icao)) return null;
    const procedures = dataManager.getAirportProcedures(icao.toUpperCase());
    if (procedures) {
      logger.main.info(
        `[User] Loaded procedures for ${icao.toUpperCase()}: ${procedures.sids.length} SIDs, ${procedures.stars.length} STARs, ${procedures.approaches.length} approaches`
      );
    }
    return procedures;
  });

  // New navigation data handlers
  handle('nav:getDataSources', () => dataManager.getDataSources());

  const faaChartSettings = (): FaaChartSettings => ({
    enabled: getFaaChartDownload(),
    ...faaChartStatus(),
    procedures: faaCopterDownloadState(),
  });
  handle('nav:getFaaChartStatus', () => faaChartSettings());
  handle('nav:getFaaCharts', (_, icao: string) => {
    if (typeof icao !== 'string') return null;
    // The first US airport of a cycle starts the download; the charts follow once it is in.
    requestFaaCharts(icao);
    return faaChartsForAirport(icao);
  });
  handle('nav:getFaaChartPdf', (_, url: string) => loadFaaChartPdf(url));
  handle('nav:setFaaChartDownload', (_, enabled: boolean) => {
    setFaaChartDownload(enabled === true);
    if (enabled !== true) {
      clearDownloadedFaaCharts();
      clearDownloadedFaaCopter();
    }
    return faaChartSettings();
  });
  handle('nav:downloadFaaCharts', async () => {
    // Both FAA files: the chart list, and the coded procedures with the fix list.
    if (getFaaChartDownload()) await Promise.all([downloadFaaCharts(), downloadFaaCopter()]);
    return faaChartSettings();
  });

  handle('nav:getATCForAirport', (_, icao: string, lat: number, lon: number) => {
    const c = validateCoordinates(lat, lon, 1);
    if (isInvalidCoords(c)) throw new Error(c.error);
    return dataManager.getATCForAirport(String(icao).slice(0, 8), c.lat, c.lon);
  });

  handle('nav:getATCByFacility', (_, facilityId: string) => {
    if (!facilityId || typeof facilityId !== 'string') return null;
    return dataManager.getATCByFacility(facilityId);
  });

  handle('nav:getAllATCControllers', () => dataManager.getAllATCControllers());

  handle('nav:getHoldingPatterns', (_, fixId: string) => {
    if (!fixId || typeof fixId !== 'string') return [];
    return dataManager.getHoldingPatternsForFix(fixId);
  });

  handle('nav:getAirportMetadata', (_, icao: string) => {
    // Main-process events get the airport too, not only the renderer's.
    Sentry.setTag('airport', icao);
    Sentry.addBreadcrumb({ category: 'navigation', message: `Airport ${icao}`, level: 'info' });
    if (!isValidICAO(icao)) return null;
    return dataManager.getAirportMetadata(icao.toUpperCase());
  });

  handle('nav:getTransitionAltitude', (_, icao: string) => {
    if (!isValidICAO(icao)) return null;
    return dataManager.getTransitionAltitude(icao.toUpperCase());
  });

  // Bulk data retrieval for map layers (with coordinates resolved)
  handle('nav:getAllHoldingPatterns', () => dataManager.getAllHoldingPatternsWithCoords());

  // ==========================================================================
  // Bounds-based queries (SQLite direct - more efficient for large datasets)
  // ==========================================================================

  handle(
    'nav:getNavaidsInBounds',
    (
      _,
      minLat: number,
      maxLat: number,
      minLon: number,
      maxLon: number,
      types?: string[],
      limit?: number
    ) => {
      return dataManager.getNavaidsInBoundsSql(minLat, maxLat, minLon, maxLon, types, limit);
    }
  );

  handle(
    'nav:getWaypointsInBounds',
    (_, minLat: number, maxLat: number, minLon: number, maxLon: number, limit?: number) => {
      return dataManager.getWaypointsInBoundsSql(minLat, maxLat, minLon, maxLon, limit);
    }
  );

  handle(
    'nav:resolveWaypointCoords',
    (_, waypointId: string, region?: string, airportLat?: number, airportLon?: number) => {
      if (!waypointId || typeof waypointId !== 'string') return null;
      return dataManager.resolveWaypointCoords(waypointId, region, airportLat, airportLon);
    }
  );

  handle(
    'nav:resolveNavaidCoords',
    (_, navaidId: string, region?: string, airportLat?: number, airportLon?: number) => {
      if (!navaidId || typeof navaidId !== 'string') return null;
      return dataManager.resolveNavaidCoords(navaidId, region, airportLat, airportLon);
    }
  );

  on('log:error', (_, msg: string, args: unknown[]) => logger.error(`[Renderer] ${msg}`, ...args));
  on('log:warn', (_, msg: string, args: unknown[]) => logger.warn(`[Renderer] ${msg}`, ...args));
  on('log:info', (_, msg: string, args: unknown[]) => logger.info(`[Renderer] ${msg}`, ...args));

  // Flight plan file handling
  handle('flightplan:openFile', async () => {
    const xplanePath = dataManager.getXPlanePath();
    const defaultPath = xplanePath ? path.join(xplanePath, 'Output', 'FMS plans') : undefined;

    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Open Flight Plan',
      defaultPath,
      filters: [
        { name: 'X-Plane Flight Plans', extensions: ['fms'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    };

    try {
      let result: Electron.OpenDialogReturnValue;
      if (mainWindow && !mainWindow.isDestroyed()) {
        result = await dialog.showOpenDialog(mainWindow, dialogOptions);
      } else {
        result = await dialog.showOpenDialog(dialogOptions);
      }

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }

      const filePath = result.filePaths[0]!;
      app.addRecentDocument(filePath);
      const content = fs.readFileSync(filePath, 'utf-8');
      const fileName = path.basename(filePath);

      return { content, fileName };
    } catch (err) {
      logger.main.error('Failed to open flight plan file', err);
      return null;
    }
  });

  // Aircraft performance files (.lnmperf): opened and saved where the pilot picks.
  handle('performance:openFile', async () => {
    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Import Aircraft Performance',
      filters: [
        { name: 'Aircraft Performance', extensions: ['lnmperf'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    };
    try {
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, dialogOptions)
          : await dialog.showOpenDialog(dialogOptions);
      if (result.canceled || result.filePaths.length === 0) return null;
      const filePath = result.filePaths[0]!;
      // A performance file is a few kilobytes; anything far bigger is not one.
      if (fs.statSync(filePath).size > 1024 * 1024) {
        logger.main.warn(`performance:openFile refused ${path.basename(filePath)}: too large`);
        return { content: null, fileName: path.basename(filePath), error: 'too_large' };
      }
      return {
        content: fs.readFileSync(filePath, 'utf-8'),
        fileName: path.basename(filePath),
        error: null,
      };
    } catch (err) {
      logger.main.error('Failed to open performance file', err);
      return { content: null, fileName: null, error: 'read_failed' };
    }
  });

  handle('performance:windsAloft', async (_, points: unknown) => {
    const valid =
      Array.isArray(points) &&
      points.length > 0 &&
      points.length <= MAX_WIND_POINTS &&
      points.every(
        (p) =>
          isRecord(p) &&
          typeof p.latitude === 'number' &&
          typeof p.longitude === 'number' &&
          Math.abs(p.latitude) <= 90 &&
          Math.abs(p.longitude) <= 180
      );
    if (!valid) return { data: null, error: 'Invalid points' };
    return proxyFetch(windsAloftUrl(points as { latitude: number; longitude: number }[]), {
      timeoutMs: 10_000,
      maxBytes: 4 * 1024 * 1024,
    });
  });

  handle('performance:saveFile', async (_, args: unknown) => {
    const { fileName, content } = (args ?? {}) as { fileName?: unknown; content?: unknown };
    if (
      typeof fileName !== 'string' ||
      typeof content !== 'string' ||
      content.length > 1024 * 1024
    ) {
      logger.main.warn('performance:saveFile rejected its arguments');
      return null;
    }
    const dialogOptions: Electron.SaveDialogOptions = {
      title: 'Export Aircraft Performance',
      defaultPath: path.basename(fileName).replace(/[^\w .-]/g, '_'),
      filters: [{ name: 'Aircraft Performance', extensions: ['lnmperf'] }],
    };
    try {
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showSaveDialog(mainWindow, dialogOptions)
          : await dialog.showSaveDialog(dialogOptions);
      if (result.canceled || !result.filePath) return null;
      fs.writeFileSync(result.filePath, content, 'utf-8');
      return result.filePath;
    } catch (err) {
      logger.main.error('Failed to save performance file', err);
      return null;
    }
  });

  handle('flightplan:enrich', async (_, fmsData: unknown) => {
    try {
      // Lazy import to avoid loading at startup
      const { enrichFlightPlan } = await import('./lib/flightplan/fmsResolver');
      const ourCycle = dataManager.getDataSources()?.global?.cycle ?? undefined;
      return enrichFlightPlan(fmsData as import('./types/fms').FMSFlightPlan, ourCycle);
    } catch (err) {
      logger.main.error('Failed to enrich flight plan', err);
      return null;
    }
  });

  handle('flightplan:resolveRoute', async (_, draft: unknown) => {
    try {
      const { resolveRoute } = await import('./lib/flightplan/builder/routeResolver');
      const { enrichFlightPlan } = await import('./lib/flightplan/fmsResolver');
      const { refreshOceanicTracks } = await import('./lib/flightplan/builder/oceanicTracks');
      await refreshOceanicTracks();
      const cycle = dataManager.getDataSources()?.global?.cycle ?? undefined;
      const resolution = resolveRoute(
        withShownPlanAirports(
          draft as import('./lib/flightplan/builder/types').PlanDraft,
          airportCodes()
        ),
        cycle,
        (icao) => dataManager.getAirportElevation(icao),
        // A fix X-Plane's database lacks is looked up in the FAA's list (US fixes).
        faaFixNear
      );
      if (!resolution) return null;
      return { ...resolution, enriched: enrichFlightPlan(resolution.plan, cycle) };
    } catch (err) {
      logger.main.error('Failed to resolve route', err);
      return null;
    }
  });

  handle('flightplan:autoRoute', async (_, request: unknown) => {
    try {
      const { autoRoute, tracksForRouting } =
        await import('./lib/flightplan/builder/autoRouteInProcess');
      const { refreshOceanicTracks } = await import('./lib/flightplan/builder/oceanicTracks');
      await refreshOceanicTracks();
      const {
        departure,
        arrival,
        cruiseAltitudeFt,
        routeFrom,
        routeTo,
        exits,
        entries,
        track,
        airways,
        directLegs,
        restrictedAirspace,
      } = request as import('./lib/flightplan/builder/types').AutoRouteRequest;
      if (!departure || !arrival) return null;
      const input = {
        departure,
        arrival,
        from: routeFrom ?? departure,
        to: routeTo ?? arrival,
        exits,
        entries,
        cruiseAltitudeFt,
        airways: (airways === 'high' || airways === 'low' ? airways : 'cruise') as AirwayPreference,
        directLegs: directLegs !== false,
        restrictedAirspace: (restrictedAirspace === 'avoid'
          ? 'avoid'
          : 'cross') as RestrictedAirspacePolicy,
        track: typeof track === 'string' && NAT_TRACK_RE.test(track) ? track : undefined,
      };
      const startedAt = Date.now();
      const logTrace = (message: string) => logger.main.debug(`Auto route pass ${message}`);
      // Off the main thread, so a long search never freezes the window or other IPC calls.
      const { result, where } = await routeWithFallback(
        async () => {
          const routed = await autoRouteInWorker(getDbPath(), input, tracksForRouting(input.track));
          routed.trace.forEach(logTrace);
          return routed.result;
        },
        () => autoRoute({ ...input, trace: logTrace }),
        isDbReady,
        (err) =>
          logger.main.warn(
            `Auto route worker failed after ${Date.now() - startedAt}ms: ${errorMessage(err)}`
          )
      );
      logger.main.info(
        `Auto route ${departure.icao}-${arrival.icao}: ${result ? 'found' : 'none'} in ${Date.now() - startedAt}ms (${where})`
      );
      return result;
    } catch (err) {
      logger.main.error('Auto route failed', err);
      return null;
    }
  });

  handle('flightplan:oceanicTracks', async () => {
    try {
      const { refreshOceanicTracks, resolvedFeed } =
        await import('./lib/flightplan/builder/oceanicTracks');
      const { getWaypointNearestById } =
        await import('./lib/xplaneServices/dataService/navdata/navCache');
      await refreshOceanicTracks();
      // The download can finish after a quit has closed the database (Sentry X-DISPATCH-A3):
      // the window is gone by then, so the fixes are left unplaced.
      return resolvedFeed((id, near) =>
        isDbReady()
          ? getWaypointNearestById(id, near.latitude, near.longitude, TRACK_FIX_SEARCH_NM)
          : null
      );
    } catch (err) {
      logger.main.error('Failed to load NAT tracks', err);
      const reason = errorMessage(err);
      return { messages: [], fetchedAt: null, error: reason };
    }
  });

  handle('flightplan:exportPlan', async (_, args: Partial<PlanExportArgs> | undefined) => {
    const format = isPlanExportFormatId(args?.format) ? args.format : null;
    const filename = typeof args?.filename === 'string' ? args.filename : '';
    const content = typeof args?.content === 'string' ? args.content : '';
    // The name is the format's own: a fixed file (corte.in) or the format's extension, so a
    // remote client cannot drop a file of another kind into the add-on's folder.
    const file = format ? planExportFormat(format).file : null;
    const nameFits =
      file !== null &&
      ('name' in file
        ? filename === file.name
        : /^[A-Za-z0-9_-]+\.[a-z]+$/.test(filename) && filename.endsWith(file.extension));
    if (!format || !nameFits || !content || content.length > 1_000_000) {
      return { success: false, code: 'invalid', error: 'Invalid flight plan' };
    }
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) {
      return { success: false, code: 'no_xplane_path', error: 'X-Plane path is not set' };
    }
    const dir = await resolveExportDir(xplanePath, format, {
      platform: process.platform,
      documentsPath: app.getPath('documents'),
      gtnSimData: process.env.GTNSIMDATA,
    });
    if (!dir) {
      logger.main.warn(`Flight plan export: no aircraft folder for ${format}`);
      return { success: false, code: 'aircraft_not_found', error: 'Aircraft not found' };
    }
    const target = path.join(dir, filename);
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      if (planExportFormat(format).mode === 'append') {
        const existing = fs.existsSync(target) ? await fs.promises.readFile(target, 'utf-8') : '';
        const { text, name } = appendCorteRoute(existing, content);
        await fs.promises.writeFile(target, text, 'utf-8');
        logger.main.info(`Flight plan ${name} appended to ${target}`);
      } else {
        await fs.promises.writeFile(target, content, 'utf-8');
        logger.main.info(`Flight plan written to ${target}`);
      }
      return { success: true, path: target };
    } catch (err) {
      const reason = errorMessage(err);
      logger.main.warn(`Flight plan write failed for ${target}: ${reason}`);
      return { success: false, code: 'write_failed', error: reason };
    }
  });

  // SimBrief API
  handle('simbrief:fetchLatest', async (_, user: string) => {
    if (typeof user !== 'string' || !isSimbriefUser(user)) {
      return { success: false, code: 'invalid_user', error: 'Invalid Pilot ID or username' };
    }

    // The response is parsed and trimmed here, in main, so the renderer gets a 0.5 MB plan
    // instead of the 3 MB the fetcher sends (NOTAM archive, HTML briefing, images).
    const startedAt = Date.now();
    const result = parseOfpResponse(await proxyFetch(simbriefFetchUrl(user)));
    if (!result.success) {
      logger.main.warn(
        `SimBrief fetch failed in ${Date.now() - startedAt}ms: ${result.code} (${result.error})`
      );
    }
    return result;
  });

  // Navigraph sign-in (device flow) and SimBrief generation. Desktop only: the tokens are
  // this PC's, and a tablet never starts a sign-in or a generation on its behalf.
  handle('navigraph:status', () => navigraphSession().status());
  handle('navigraph:startSignIn', () => navigraphSession().startSignIn());
  handle('navigraph:completeSignIn', () => navigraphSession().completeSignIn());
  handle('navigraph:cancelSignIn', () => navigraphSession().cancelSignIn());
  handle('navigraph:signOut', () => navigraphSession().signOut());

  /**
   * One call to SimBrief's API v2 as the signed-in pilot; null when nobody is signed in.
   * Sent once: a token SimBrief refuses (401) means nothing happened there, so that one case
   * is sent again with a fresh token; no other failure is ever retried.
   */
  async function simbriefCallAsPilot(url: string, body?: string): Promise<OfpHttpResult | null> {
    const session = navigraphSession();
    let result: OfpHttpResult | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await session.getAccessToken();
      if (!token) break;
      result = await proxyFetch(url, {
        body,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }),
        },
        // SimBrief computes the whole OFP before it answers a generation.
        timeoutMs: body === undefined ? 30_000 : 120_000,
        maxBytes: 32 * 1024 * 1024,
      });
      if (result.statusCode !== 401) break;
      session.discardAccessToken();
    }
    return result;
  }

  /** An OFP from the API as the signed-in pilot, with failures logged. */
  async function simbriefAsPilot(
    what: string,
    url: string,
    parse: (result: OfpHttpResult) => SimBriefFetchResult,
    body?: string
  ): Promise<SimBriefFetchResult> {
    const startedAt = Date.now();
    const answer = await simbriefCallAsPilot(url, body);
    const result: SimBriefFetchResult = answer
      ? parse(answer)
      : { success: false, code: 'not_signed_in', error: 'Not signed in to Navigraph' };
    if (!result.success) {
      logger.main.warn(
        `SimBrief ${what} failed in ${Date.now() - startedAt}ms: ${result.code} (${result.error})`
      );
    }
    return result;
  }

  // SimBrief's aircraft types and their shared airframes: public, and the same for everyone,
  // so one good answer serves the session.
  let simbriefAircraft: SimbriefAircraft[] = [];
  handle('simbrief:aircraft', async () => {
    if (simbriefAircraft.length === 0) {
      const result = await proxyFetch(SIMBRIEF_AIRCRAFT_URL, {
        headers: { Accept: 'application/json' },
        timeoutMs: 20_000,
        maxBytes: 16 * 1024 * 1024,
      });
      simbriefAircraft = parseSimbriefAircraft(result.data);
      if (simbriefAircraft.length === 0 && !result.error) {
        logger.main.warn('SimBrief aircraft list: answer had no aircraft in it');
      }
    }
    return simbriefAircraft;
  });

  // The signed-in pilot's own airframes; none when signed out or when the call fails.
  handle('simbrief:userAirframes', async () => {
    const answer = await simbriefCallAsPilot(SIMBRIEF_USER_AIRFRAMES_URL);
    const airframes = parseUserAirframes(answer?.data ?? null);
    // An empty list is a pilot with no airframe of their own, not an unread answer.
    if (answer && airframes.length === 0 && answerShape(answer.data) !== '[0]') {
      logger.main.warn(
        `SimBrief own airframes: none read (HTTP ${answer.statusCode ?? answer.error}, shape ${answerShape(answer.data)})`
      );
    }
    return airframes;
  });

  handle(
    'simbrief:generate',
    (_, raw: unknown): Promise<SimBriefFetchResult> | SimBriefFetchResult => {
      const request = validateGenerateRequest(raw);
      if (!request) {
        logger.main.warn('SimBrief generate rejected: malformed request');
        return { success: false, code: 'generate_failed', error: 'Invalid request' };
      }
      const form = buildGenerateForm(request);
      return simbriefAsPilot(
        'generate',
        SIMBRIEF_GENERATE_URL,
        parseGenerateResponse,
        new URLSearchParams(form).toString()
      ).then((result) => {
        // What was sent, beside SimBrief's reason logged just above.
        if (!result.success && result.code === 'generate_failed') {
          logger.main.warn(`SimBrief generate was sent: ${describeGenerateForm(form)}`);
        }
        return result;
      });
    }
  );

  // The signed-in pilot's recent flight plans, and one of them in full by its ID.
  handle('simbrief:flightplans', async () => {
    const answer = await simbriefCallAsPilot(`${SIMBRIEF_FLIGHTPLANS_URL}?limit=8`);
    const flights = parseFlightList(answer?.data ?? null);
    if (answer && flights.length === 0 && answerShape(answer.data) !== '[0]') {
      logger.main.warn(
        `SimBrief flight list: no flights read (HTTP ${answer.statusCode ?? answer.error}, shape ${answerShape(answer.data)})`
      );
    }
    return flights;
  });
  handle(
    'simbrief:fetchFlightplan',
    (_, id: unknown): Promise<SimBriefFetchResult> | SimBriefFetchResult => {
      if (typeof id !== 'string' || !FLIGHT_ID_RE.test(id)) {
        return { success: false, code: 'bad_response', error: 'Invalid flight plan ID' };
      }
      return simbriefAsPilot(
        'flight plan',
        `${SIMBRIEF_FLIGHTPLANS_URL}/${id}`,
        parseSignedInResponse
      );
    }
  );

  // SimBrief's OFP layouts: public and the same for everyone, so one good answer serves the session.
  let simbriefLayouts: SimbriefLayout[] = [];
  handle('simbrief:layouts', async () => {
    if (simbriefLayouts.length === 0) {
      const result = await proxyFetch(SIMBRIEF_INPUTS_URL, {
        headers: { Accept: 'application/json' },
        timeoutMs: 20_000,
      });
      simbriefLayouts = parseLayouts(result.data);
      if (simbriefLayouts.length === 0 && !result.error) {
        logger.main.warn('SimBrief layouts: answer had no layouts in it');
      }
    }
    return simbriefLayouts;
  });

  // SimBrief's takeoff and landing calculators, as the signed-in pilot. One call per click.
  handle('simbrief:performance', async (_, raw: unknown): Promise<PerformanceResult> => {
    const request = validatePerformanceRequest(raw);
    if (!request) {
      logger.main.warn('SimBrief performance rejected: malformed request');
      return { success: false, code: 'failed', error: 'Invalid request' };
    }
    const startedAt = Date.now();
    const answer = await simbriefCallAsPilot(performanceUrl(request));
    const result: PerformanceResult = answer
      ? parsePerformanceResponse(answer)
      : { success: false, code: 'not_signed_in', error: 'Not signed in to Navigraph' };
    if (result.success) {
      logger.main.info(
        `SimBrief ${request.kind} performance: shape ${answerShape(answer?.data ?? null)}`
      );
    }
    if (!result.success) {
      logger.main.warn(
        `SimBrief ${request.kind} performance failed in ${Date.now() - startedAt}ms: ${result.code} (${result.error})`
      );
    }
    return result;
  });

  // The signed-in pilot's latest OFP: no Pilot ID needed, and it reads a private plan too.
  handle('simbrief:fetchLatestSignedIn', () =>
    simbriefAsPilot('latest', SIMBRIEF_LATEST_URL, parseSignedInResponse)
  );

  handle(
    'simbrief:downloadFmsFile',
    async (_, args: { url: string; targetDir: string; filename: string }) => {
      const validated = validateDownloadArgs(args ?? {});
      if (!validated.ok) {
        logger.main.warn(
          `downloadFmsFile rejected args: ${validated.error} (filename=${JSON.stringify((args ?? {}).filename)})`
        );
        return { success: false, error: validated.error };
      }
      const { url, targetDir, filename } = validated;

      const startedAt = Date.now();
      try {
        await fs.promises.mkdir(targetDir, { recursive: true });
      } catch (err) {
        const reason = errorMessage(err);
        logger.main.warn(`downloadFmsFile mkdir failed for ${targetDir}: ${reason}`);
        return { success: false, error: `Couldn't create folder: ${reason}` };
      }

      const result = await proxyDownload(url);
      if (!result.data) {
        return { success: false, error: result.error ?? 'Download failed' };
      }

      const targetPath = path.join(targetDir, filename);
      try {
        await fs.promises.writeFile(targetPath, result.data);
      } catch (err) {
        const reason = errorMessage(err);
        logger.main.warn(`downloadFmsFile write failed for ${targetPath}: ${reason}`);
        return { success: false, error: `Couldn't write file: ${reason}` };
      }

      const elapsed = Date.now() - startedAt;
      logger.main.info(
        `downloadFmsFile wrote ${filename} to ${targetDir} (${result.data.length} bytes) in ${elapsed}ms`
      );
      return { success: true, path: targetPath };
    }
  );

  handle('app:pickDirectory', async (_, opts?: { title?: string; defaultPath?: string }) => {
    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
      title: opts?.title ?? 'Select folder',
      defaultPath: opts?.defaultPath,
    };

    try {
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, dialogOptions)
          : await dialog.showOpenDialog(dialogOptions);

      if (result.canceled || result.filePaths.length === 0) return null;
      return result.filePaths[0]!;
    } catch (err) {
      logger.main.error('app:pickDirectory failed', err);
      return null;
    }
  });

  handle('launcher:scanAircraft', async () => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return { success: false, error: 'X-Plane path not configured', aircraft: [] };
    try {
      const { getLauncher } = await getLauncherModule();
      const aircraft = await getLauncher(xplanePath).scanAircraft();
      return { success: true, aircraft };
    } catch (error) {
      logger.launcher.error('Failed to scan aircraft', error);
      return { success: false, error: (error as Error).message, aircraft: [] };
    }
  });

  handle('launcher:getAircraft', async () => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return [];
    try {
      const { getLauncher } = await getLauncherModule();
      return getLauncher(xplanePath).getAircraft();
    } catch (error) {
      logger.launcher.error('Failed to get aircraft', error);
      return [];
    }
  });

  handle('launcher:getWeatherPresets', async () => {
    const { WEATHER_PRESETS } = await getLauncherModule();
    return WEATHER_PRESETS;
  });

  handle(
    'launcher:launch',
    async (
      _,
      payload: unknown,
      extraArgs?: string[],
      env?: unknown
    ): Promise<LaunchResult & { airportSource: AirportSource }> => {
      const flightPayload = withHeaderAirportIds(
        payload as import('./lib/xplaneServices/client/generated/xplaneApi').FlightInit,
        airportCodes()
      );
      const { newLaunchAttemptId, reportLaunchFailure } =
        await import('./lib/xplaneServices/launch/launchReport');
      const attemptId = newLaunchAttemptId();
      const environment = launchEnvironment(flightPayload);
      const airportSource = environment.airport.source;
      const failed = (failure: LaunchFailure) => {
        const holder = failure.portHolder;
        reportLaunchFailure(
          analytics,
          attemptId,
          flightPayload,
          {
            mode: 'cold_start',
            reason: failure.code.toLowerCase() as Lowercase<LaunchFailure['code']>,
            message: failure.error,
            ...(failure.code === 'ALREADY_RUNNING'
              ? { portHolder: holder?.isXPlane ? 'xplane' : holder ? 'other' : 'none' }
              : {}),
          },
          environment
        );
        return { ...failure, airportSource };
      };

      const xplanePath = dataManager.getXPlanePath();
      if (!xplanePath) {
        return failed({
          success: false,
          error: 'X-Plane path not configured',
          code: 'PATH_NOT_CONFIGURED',
        });
      }

      const aircraftPath = flightPayload?.aircraft?.path || 'unknown';
      const airport =
        flightPayload?.ramp_start?.airport_id ||
        flightPayload?.runway_start?.airport_id ||
        'unknown';
      logger.launcher.info(
        `[User] Launch attempt ${attemptId}: ${aircraftPath} at ${airport} (cold start)`
      );
      Sentry.setTag('aircraft', path.basename(aircraftPath, '.acf'));
      Sentry.addBreadcrumb({
        category: 'launch',
        message: `Launch ${path.basename(aircraftPath, '.acf')} at ${airport}`,
        level: 'info',
      });

      try {
        // X-Plane overwrites its log and may rewrite its settings at start: keep the last ones.
        const [{ backupXPlaneLog }, { backupPreferences }] = await Promise.all([
          import('./lib/addonManager/profiles/logBackup'),
          import('./lib/addonManager/profiles/preferences'),
        ]);
        backupXPlaneLog(xplanePath);
        await backupPreferences(xplanePath, Date.now());
        const { getLauncher } = await getLauncherModule();
        const result = await getLauncher(xplanePath).launch(
          flightPayload,
          extraArgs,
          parseLaunchEnv(env)
        );
        Sentry.addBreadcrumb({
          category: 'launch',
          message: result.success ? 'Launch succeeded' : `Launch failed: ${result.code}`,
          level: result.success ? 'info' : 'warning',
        });
        if (!result.success) return failed(result);
        logger.launcher.info(`[User] Launch attempt ${attemptId} successful`);
        return { ...result, airportSource };
      } catch (error) {
        const message = errorMessage(error);
        logger.launcher.error(`[User] Launch exception: ${message}`, error);
        return failed({ success: false, error: message, code: 'SPAWN_FAILED' });
      }
    }
  );

  handle('launcher:getAircraftImage', async (_, imagePath: string) => {
    if (!imagePath || typeof imagePath !== 'string') return null;

    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return null;

    const allowedDir = path.resolve(xplanePath, 'Aircraft');
    const resolved = path.resolve(imagePath);

    if (!resolved.startsWith(allowedDir + path.sep)) {
      logger.security.warn(`Blocked unauthorized file access attempt: ${resolved}`);
      return null;
    }

    const ext = path.extname(imagePath).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.bmp', '.gif'].includes(ext)) {
      logger.security.warn(`Blocked non-image file access: ${resolved}`);
      return null;
    }

    try {
      const fs = await import('fs');
      const data = await fs.promises.readFile(resolved);
      return `data:image/${ext.slice(1)};base64,${data.toString('base64')}`;
    } catch {
      return null;
    }
  });

  /** A piece of an array a 3D model reply left behind (see `sendLarge`). */
  handle('launcher:takeReplyChunk', (_, id: unknown, start: unknown, length: unknown) =>
    replyAssets.take(id, start, length)
  );

  handle(
    'launcher:getAircraftModel',
    async (_, acfPath: unknown, liveryName: unknown, fullTextures: unknown, interior: unknown) => {
      if (typeof acfPath !== 'string' || typeof liveryName !== 'string') return null;
      const xplanePath = dataManager.getXPlanePath();
      if (!xplanePath) return null;
      const aircraftRoot = path.resolve(xplanePath, 'Aircraft');
      // An aircraft's path is relative to the X-Plane folder.
      const acfFile = path.resolve(xplanePath, acfPath);
      if (!acfFile.startsWith(aircraftRoot + path.sep)) {
        logger.security.warn(`Blocked unauthorized file access attempt: ${acfFile}`);
        return null;
      }
      const startedAt = Date.now();
      try {
        const { loadAircraftModel } = await import('./lib/aircraftModel/loadAircraftModel');
        const { FULL_TEXTURE_PX, PREVIEW_TEXTURE_PX } =
          await import('./lib/aircraftModel/modelFiles');
        const model = await loadAircraftModel(
          acfFile,
          liveryName,
          aircraftRoot,
          fullTextures === true ? FULL_TEXTURE_PX : PREVIEW_TEXTURE_PX,
          interior === true ? 'interior' : 'exterior'
        );
        logger.launcher.info(
          `3D preview of ${path.basename(acfPath)}${interior === true ? ' (interior)' : ''}: ${model ? `${model.triangleCount} triangles, ${Object.keys(model.textures).length} textures` : 'no objects'} in ${Date.now() - startedAt} ms`
        );
        await logUnreadObjectDirectives();
        if (model) model.readMs = Date.now() - startedAt;
        return sendLarge(model);
      } catch (error) {
        logger.launcher.warn(`3D preview of ${path.basename(acfPath)} failed:`, error);
        return null;
      }
    }
  );

  /** Another livery's textures for a 3D preview already showing the aircraft (see `LiveryPaint`). */
  handle(
    'launcher:getLiveryPaint',
    async (
      _,
      acfPath: unknown,
      fromLivery: unknown,
      toLivery: unknown,
      fullTextures: unknown,
      stems: unknown
    ) => {
      if (
        typeof acfPath !== 'string' ||
        typeof fromLivery !== 'string' ||
        typeof toLivery !== 'string' ||
        !Array.isArray(stems) ||
        stems.length > 4096 ||
        !stems.every((stem) => typeof stem === 'string')
      ) {
        return null;
      }
      const xplanePath = dataManager.getXPlanePath();
      if (!xplanePath) return null;
      const aircraftRoot = path.resolve(xplanePath, 'Aircraft');
      const acfFile = path.resolve(xplanePath, acfPath);
      if (!acfFile.startsWith(aircraftRoot + path.sep)) {
        logger.security.warn(`Blocked unauthorized file access attempt: ${acfFile}`);
        return null;
      }
      const startedAt = Date.now();
      try {
        const { loadLiveryPaint } = await import('./lib/aircraftModel/loadAircraftModel');
        const { FULL_TEXTURE_PX, PREVIEW_TEXTURE_PX } =
          await import('./lib/aircraftModel/modelFiles');
        const paint = await loadLiveryPaint(
          acfFile,
          fromLivery,
          toLivery,
          stems as string[],
          aircraftRoot,
          fullTextures === true ? FULL_TEXTURE_PX : PREVIEW_TEXTURE_PX
        );
        logger.launcher.info(
          `3D preview livery ${toLivery} of ${path.basename(acfPath)}: ${paint?.reload ? 'reads the model again' : `${Object.keys(paint?.textures ?? {}).length} textures`} in ${Date.now() - startedAt} ms`
        );
        return sendLarge(paint);
      } catch (error) {
        logger.launcher.warn(
          `3D preview livery ${toLivery} of ${path.basename(acfPath)} failed:`,
          error
        );
        return null;
      }
    }
  );

  /** Says once, in the log, which object-file directives the 3D preview's reader did not know. */
  async function logUnreadObjectDirectives(): Promise<void> {
    const { takeUnread } = await import('./lib/aircraftModel/modelFiles');
    for (const { directive, objPath } of takeUnread()) {
      logger.launcher.warn(`3D preview: unknown object directive ${directive} in ${objPath}`);
    }
  }

  handle('launcher:getHangarScene', async () => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return null;
    const startedAt = Date.now();
    try {
      const { loadHangarScene, AIRPORT_SCENERY_DIR } =
        await import('./lib/aircraftModel/loadHangarScene');
      const { readLightTable } = await import('./lib/aircraftModel/modelFiles');
      const scene = await loadHangarScene(
        path.resolve(xplanePath, AIRPORT_SCENERY_DIR),
        await readLightTable(xplanePath)
      );
      logger.launcher.info(
        `3D preview hangar: ${scene ? `${scene.structure.triangleCount} triangles, ${scene.lights.length} lights` : 'not in this installation'} in ${Date.now() - startedAt} ms`
      );
      await logUnreadObjectDirectives();
      if (scene) scene.readMs = Date.now() - startedAt;
      return sendLarge(scene);
    } catch (error) {
      logger.launcher.warn('3D preview hangar failed:', error);
      return null;
    }
  });

  handle('launcher:getApronScenery', async (_, belt: unknown) => {
    const xplanePath = dataManager.getXPlanePath();
    if (!xplanePath) return null;
    const startedAt = Date.now();
    try {
      const { loadApronScenery, DEFAULT_SCENERY_DIR, TREE_BELTS } =
        await import('./lib/aircraftModel/loadApronScenery');
      const { readLightTable } = await import('./lib/aircraftModel/modelFiles');
      const known = TREE_BELTS.find((name) => name === belt);
      if (!known) return null;
      const scenery = await loadApronScenery(
        path.resolve(xplanePath, DEFAULT_SCENERY_DIR),
        known,
        await readLightTable(xplanePath)
      );
      logger.launcher.info(
        `3D preview apron (${known}): ${scenery ? `${Math.round(scenery.triangleCount)} triangles in ${scenery.parts.length} parts` : 'not in this installation'} in ${Date.now() - startedAt} ms`
      );
      await logUnreadObjectDirectives();
      if (scenery) scenery.readMs = Date.now() - startedAt;
      return sendLarge(scenery);
    } catch (error) {
      logger.launcher.warn('3D preview apron failed:', error);
      return null;
    }
  });

  // X-Plane API handlers (REST + WebSocket)
  // REST goes through main process to avoid CORS issues with localhost
  handle('xplaneService:setPort', async (_, port: unknown) => {
    const n = Number(port);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return;
    const { getXPlaneService } = await getXPlaneModule();
    getXPlaneService().setPort(n);
  });

  handle('xplaneService:isAPIAvailable', async () => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().isAPIAvailable();
    } catch (error) {
      logger.main.error('Failed to check X-Plane API:', error);
      return false;
    }
  });

  handle('xplaneService:getCapabilities', async () => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().getCapabilities();
    } catch (error) {
      logger.main.error('Failed to get capabilities:', error);
      return null;
    }
  });

  handle(
    'xplaneService:startFlight',
    async (_, payload): Promise<StartFlightResult & { airportSource: AirportSource }> => {
      const flightPayload = withHeaderAirportIds(
        payload as import('./lib/xplaneServices/client/generated/xplaneApi').FlightInit,
        airportCodes()
      );
      const { newLaunchAttemptId, reportLaunchFailure } =
        await import('./lib/xplaneServices/launch/launchReport');
      const attemptId = newLaunchAttemptId();
      const environment = launchEnvironment(flightPayload);
      const airportSource = environment.airport.source;
      const failed = (failure: StartFlightFailure, cause?: unknown) => {
        const send = (env: typeof environment): void =>
          reportLaunchFailure(
            analytics,
            attemptId,
            flightPayload,
            {
              mode: 'change_flight',
              reason: failure.reason,
              message: failure.error,
              xplaneCode: failure.code,
              httpStatus: failure.httpStatus,
              connectionDropped: failure.connectionDropped,
              cause,
            },
            env
          );
        // X-Plane refused what the app offered: find out which pack X-Plane reads
        // the airport from. The user gets the answer now; the report follows.
        if (failure.reason === 'xplane_rejected') {
          void withXPlanePacks(environment, flightPayload).then(send);
        } else {
          send(environment);
        }
        return { ...failure, airportSource };
      };

      try {
        const aircraftName = path.basename(flightPayload?.aircraft?.path ?? 'unknown', '.acf');
        logger.launcher.info(`[User] Launch attempt ${attemptId}: ${aircraftName} (change flight)`);
        // The cold start logs its JSON in the launcher; this is the same line for a flight change.
        logger.launcher.info(`Flight JSON: ${JSON.stringify(flightPayload)}`);
        Sentry.setTag('aircraft', aircraftName);
        Sentry.addBreadcrumb({
          category: 'launch',
          message: `Change flight to ${aircraftName}`,
          level: 'info',
        });
        const { getXPlaneService } = await getXPlaneModule();
        const result = await getXPlaneService().startFlight(flightPayload);
        Sentry.addBreadcrumb({
          category: 'launch',
          message: result.success
            ? 'Change flight accepted'
            : `Change flight failed: ${result.reason}${result.code ? ` (${result.code})` : ''}`,
          level: result.success ? 'info' : 'warning',
        });
        if (!result.success) return failed(result);
        if (result.connectionDropped) {
          // X-Plane stalls its web server while it loads an aircraft; it came back.
          logger.launcher.warn(
            `Launch attempt ${attemptId}: connection dropped, X-Plane came back (${result.connectionDropped})`
          );
        }
        return { ...result, airportSource };
      } catch (error) {
        return failed({ success: false, reason: 'exception', error: errorMessage(error) }, error);
      }
    }
  );

  handle('xplaneService:getDataref', async (_, datarefName: string) => {
    if (!datarefName || typeof datarefName !== 'string') return null;
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().getDataref(datarefName);
    } catch {
      return null;
    }
  });

  handle('xplaneService:setDataref', async (_, datarefName: string, value: number | number[]) => {
    if (!datarefName || typeof datarefName !== 'string') {
      return { success: false, error: 'Invalid dataref name' };
    }
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().setDataref(datarefName, value);
    } catch (error) {
      logger.main.error('Failed to set X-Plane dataref', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplaneService:commandExists', async (_, commandName: unknown) => {
    if (!commandName || typeof commandName !== 'string') return false;
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().commandExists(commandName);
    } catch {
      return false;
    }
  });

  handle('xplaneService:activateCommand', async (_, commandName: string, duration: number = 0) => {
    if (!commandName || typeof commandName !== 'string') {
      return { success: false, error: 'Invalid command name' };
    }
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().activateCommand(commandName, duration);
    } catch (error) {
      logger.main.error('Failed to activate X-Plane command', error);
      return { success: false, error: (error as Error).message };
    }
  });

  // WebSocket streaming
  handle('xplaneService:startStateStream', async (event) => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      const sender = event.sender;
      getXPlaneService().startStateStream(streamSubscriberId(event), {
        onUpdate: (state: PlaneState) => {
          if (!sender.isDestroyed()) sender.send('xplaneService:stateUpdate', state);
        },
        onConnectionChange: (connected: boolean) => {
          if (!sender.isDestroyed()) sender.send('xplaneService:connectionChange', connected);
          // The strip window's own stream decides whether the strip has a sim to show.
          if (isFlightStripWindowOpen() && sender === flightStripWindow!.webContents) {
            flightStripSimPresence?.update(connected);
          }
        },
        onStateClear: () => {
          if (!sender.isDestroyed()) sender.send('xplaneService:stateClear');
        },
      });
      return { success: true };
    } catch (error) {
      logger.main.error('Failed to start X-Plane state stream', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplaneService:setTrafficEnabled', async (event, enabled: boolean) => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      const sender = event.sender;
      getXPlaneService().setTrafficEnabled(
        streamSubscriberId(event),
        enabled === true,
        (snapshot) => {
          if (!sender.isDestroyed()) sender.send('xplaneService:trafficUpdate', snapshot);
        }
      );
      return { success: true };
    } catch (error) {
      logger.main.error('Failed to toggle X-Plane traffic stream', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplaneService:stopStateStream', async (event) => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      getXPlaneService().stopStateStream(streamSubscriberId(event));
      return { success: true };
    } catch (error) {
      logger.main.error('Failed to stop X-Plane state stream', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplaneService:forceReconnect', async () => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      getXPlaneService().forceReconnect();
      return { success: true };
    } catch (error) {
      logger.main.error('Failed to force X-Plane state stream reconnect', error);
      return { success: false, error: (error as Error).message };
    }
  });

  handle('xplaneService:isStreamConnected', async () => {
    try {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().isStreamConnected();
    } catch {
      return false;
    }
  });

  // Addon Manager IPC handlers (extracted to separate module)
  registerAddonManagerIPC(() => dataManager.getXPlanePath(), {
    // A Gateway pack is a base64 zip inside JSON: tens of megabytes on a slow link.
    fetchJson: (url) => proxyFetch(url, { timeoutMs: 180_000, maxBytes: 512 * 1024 * 1024 }),
  });
  registerCompanionAppsIPC(() => mainWindow);
  registerSharedPlanIpc({ handle, on, broadcast });
  registerFlightRecorderIPC({
    getMainWindow: () => mainWindow,
    getAirportName: (icao) => dataManager.getAirportName(icao),
    getAirportFacts: (icao) => dataManager.getAirportFacts(icao),
    getAirportsInBounds: (minLat, maxLat, minLon, maxLon) =>
      dataManager.getAirportsInBounds(minLat, maxLat, minLon, maxLon),
    getAirportData: (icao) => dataManager.getAirportData(icao),
    getDataref: async (name) => {
      const { getXPlaneService } = await getXPlaneModule();
      return getXPlaneService().getDataref(name);
    },
    attachSink: (sink) => {
      void getXPlaneModule().then(({ setRecorderSink }) => setRecorderSink(sink));
    },
  });
  registerXPlaneLogIPC(() => dataManager.getXPlanePath());

  handle('taxi:writeRoute', async (_, json: string) => {
    try {
      const xplanePath = dataManager.getXPlanePath();
      if (!xplanePath) {
        return { success: false, error: 'X-Plane path not configured' };
      }

      const outputDir = path.join(xplanePath, 'Output', 'x-dispatch');
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      const filePath = path.join(outputDir, 'route.json');
      fs.writeFileSync(filePath, json, 'utf-8');
      logger.data.info(`Taxi route written to ${filePath}`);
      return { success: true, path: filePath };
    } catch (error) {
      // The X-Plane folder refusing the write is the pilot's disk, not a fault of ours;
      // the caller shows the failure (Sentry X-DISPATCH-2P).
      logger.data.warn('Failed to write taxi route', error);
      return { success: false, error: (error as Error).message };
    }
  });
}

// Enable remote debugging port for chrome-devtools-mcp (dev only)
if (!app.isPackaged) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222');
}

// Deep links: xdispatch://airport/ICAO, xdispatch://route?from=…, see lib/nativeShell/appUrl.
const PROTOCOL = APP_URL_SCHEME;

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1]!)]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

function focusMainWindow(): void {
  // `if (mainWindow)` alone passes a destroyed BrowserWindow (still truthy),
  // and any method on it throws "Object has been destroyed". Sentry
  // X-DISPATCH-6.
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

/** Brings the main window up, opening a new one when it is gone (the app outlived it). */
function showOrCreateMainWindow(): void {
  // createWindow() touches `screen` via electron-window-state, which throws until ready.
  if (!app.isReady()) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    focusMainWindow();
    return;
  }
  mainWindow = createWindow();
}

function dispatchAppAction(action: AppAction): void {
  // Not focusMainWindow(): with the window gone (closed while the app stays in the Dock,
  // or only the flight strip left) the action was queued and nothing came up.
  showOrCreateMainWindow();
  if (pendingAppActions.isReady() && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:action', action);
    return;
  }
  pendingAppActions.push(action);
}

function handleAppUrl(url: string): void {
  const action = parseAppUrl(url);
  if (!action) {
    logger.main.warn(`Ignoring app URL that does not parse: ${url.slice(0, 200)}`);
    return;
  }
  logger.main.info(`App URL: ${action.kind}${action.source ? ` from ${action.source}` : ''}`);
  dispatchAppAction(action);
}

/** A .fms the OS handed us: double-click, Open With, drop on the dock icon. */
function handleFilePath(filePath: string): void {
  if (!isFmsFileArg(filePath) || !fs.existsSync(filePath)) {
    logger.main.warn(`Ignoring file the OS asked to open: ${filePath.slice(0, 200)}`);
    return;
  }
  openableFiles.add(filePath);
  void app.whenReady().then(() => app.addRecentDocument(filePath));
  logger.main.info('Opening a flight plan file from the OS');
  dispatchAppAction({ kind: 'import-file', path: filePath });
}

function recentAirportsFile(): string {
  return path.join(app.getPath('userData'), 'recent-airports.json');
}

function loadRecentAirports(): void {
  try {
    recentAirports = parseRecentAirports(
      JSON.parse(fs.readFileSync(recentAirportsFile(), 'utf-8'))
    );
  } catch {
    recentAirports = [];
  }
}

/**
 * The application menu (it lists the recent airports under Flight), the Dock menu on
 * macOS and the jump list on Windows, all in the UI language.
 */
function refreshRecentsMenus(): void {
  installAppMenu();
  const labels = { recentAirports: nativeLabels.menu.recentAirports };
  const shown = desktopPrefs.recentAirportsMenu ? recentAirports : [];
  if (process.platform === 'darwin' && app.dock) {
    const template = buildDockMenuTemplate(shown, labels, (icao) =>
      dispatchAppAction({ kind: 'airport', icao })
    );
    app.dock.setMenu(Menu.buildFromTemplate(template));
  } else if (process.platform === 'win32' && app.isPackaged) {
    const categories = buildJumpListCategories(shown, labels, process.execPath);
    const result = app.setJumpList(categories.length > 0 ? categories : null);
    // Windows refuses the list when the user turned recent items off; nothing to act on.
    if (result !== 'ok') logger.main.info(`Jump list not set: ${result}`);
  }
}

function recordRecentAirport(icao: string, name: string): void {
  recentAirports = addRecentAirport(recentAirports, { icao, name });
  try {
    fs.writeFileSync(recentAirportsFile(), JSON.stringify(recentAirports));
  } catch (err) {
    logger.main.warn('Could not save recent airports', err);
  }
  refreshRecentsMenus();
}

/**
 * Something finished while the window was in the background: bounce the Dock
 * icon on macOS, flash the taskbar elsewhere. The flash clears on focus.
 */
function requestAttention(): void {
  if (!desktopPrefs.attention) return;
  const win = mainWindow;
  if (!win || win.isDestroyed() || win.isFocused()) return;
  if (process.platform === 'darwin') {
    app.dock?.bounce('informational');
  } else {
    win.flashFrame(true);
  }
}

/** Per-user "Open With" entry for .fms; the exe path moves with every Squirrel update. */
/**
 * Windows: the tray icon exists exactly while "keep running in the tray" is on, so a
 * hidden window always has something to bring it back and to quit from.
 */
function refreshTray(): void {
  if (process.platform !== 'win32') return;
  if (!desktopPrefs.closeToTray) {
    tray?.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'icon.png')
      : path.join(__dirname, '..', '..', 'assets', 'icon.png');
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 }));
    tray.setToolTip(app.getName());
    tray.on('click', () => showOrCreateMainWindow());
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: nativeLabels.menu.showWindow, click: () => showOrCreateMainWindow() },
      { type: 'separator' },
      { label: nativeLabels.menu.quit, click: () => app.quit() },
    ])
  );
}

/**
 * Linux AppImage: tell the desktop that xdispatch:// links and .fms files open with this
 * app. The AppImage ships no desktop entry and can be moved, so this runs on every launch.
 * The link handler becomes the default (nothing else answers that scheme); .fms only gains
 * an "Open With" entry.
 */
function registerLinuxHandlers(appImagePath: string): void {
  const share = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const applications = path.join(share, 'applications');
  const mimePackages = path.join(share, 'mime', 'packages');
  try {
    fs.mkdirSync(applications, { recursive: true });
    fs.mkdirSync(mimePackages, { recursive: true });
    fs.writeFileSync(
      path.join(applications, LINUX_DESKTOP_FILE),
      linuxDesktopEntry(appImagePath, PROTOCOL)
    );
    fs.writeFileSync(path.join(mimePackages, LINUX_MIME_FILE), linuxMimePackage());
  } catch (err) {
    logger.main.warn(`Linux link and file registration not written: ${errorMessage(err)}`);
    return;
  }
  // Each tool is optional on a given desktop; one missing only loses its part.
  const run = (command: string, args: string[]) =>
    execFile(command, args, (err) => {
      if (err) logger.main.info(`${command} failed: ${err.message}`);
    });
  run('update-mime-database', [path.join(share, 'mime')]);
  run('update-desktop-database', [applications]);
  run('xdg-mime', ['default', LINUX_DESKTOP_FILE, `x-scheme-handler/${PROTOCOL}`]);
}

function registerWindowsFileAssociations(): void {
  for (const args of windowsFmsRegistryCommands(process.execPath)) {
    execFile('reg', ['add', ...args], { windowsHide: true }, (err) => {
      if (err) logger.main.warn(`reg add ${args[0]} failed: ${err.message}`);
    });
  }
}

// A second launch quit above; this copy shows its window and takes what it was given.
app.on('second-instance', (_event, commandLine) => {
  showOrCreateMainWindow();
  // Windows/Linux: the link or file the second instance was launched with
  const url = findAppUrlInArgv(commandLine);
  if (url) handleAppUrl(url);
  const file = findFmsFileInArgv(commandLine);
  if (file) handleFilePath(file);
});

// macOS: deep link via open-url event, which can fire before the app is ready
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleAppUrl(url);
});

// macOS: a .fms opened from Finder or dropped on the dock icon
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  handleFilePath(filePath);
});

// Windows/Linux cold start: the link or file is an argument of this very process
{
  const coldStartUrl = findAppUrlInArgv(process.argv);
  if (coldStartUrl) handleAppUrl(coldStartUrl);
  const coldStartFile = findFmsFileInArgv(process.argv);
  if (coldStartFile) handleFilePath(coldStartFile);
}

/** One snapshot per launch of the window size and display scaling, as buckets. */
function reportDisplay(win: BrowserWindow): void {
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    recordWindowShown(performance.now());
    const bounds = win.getBounds();
    analytics.track('display', {
      window_width: widthBucket(bounds.width),
      scale: scaleBucket(screen.getDisplayMatching(bounds).scaleFactor),
      maximized: win.isMaximized(),
      fullscreen: win.isFullScreen(),
    });
  });
}

if (!squirrelHookRun && isPrimaryInstance) app.whenReady().then(bootstrap);

async function bootstrap(): Promise<void> {
  // Environment snapshot for production support
  logStartupEnvironment(shouldInitSentry);
  analytics.startSession();

  // Load React DevTools in development
  if (!app.isPackaged && process.platform === 'darwin') {
    const os = await import('os');
    const reactDevToolsPath = path.join(
      os.homedir(),
      '/Library/Application Support/Google/Chrome/Default/Extensions/fmkadmapgofadopljbjfkapdkoienihi'
    );
    try {
      const fs = await import('fs');
      const versions = fs.readdirSync(reactDevToolsPath);
      if (versions.length > 0) {
        const latestVersion = versions.sort().pop();
        await session.defaultSession.loadExtension(path.join(reactDevToolsPath, latestVersion!));
        logger.main.info('React DevTools loaded');
      }
    } catch {
      // DevTools not installed, skip
    }
  }

  // One dark theme: native menus, dialogs and scrollbars match it on every OS setting.
  nativeTheme.themeSource = 'dark';
  app.setAboutPanelOptions({
    applicationName: app.getName(),
    applicationVersion: app.getVersion(),
    website: PROJECT_WEBSITE,
  });
  loadRecentAirports();
  refreshRecentsMenus();
  if (process.platform === 'win32' && app.isPackaged) registerWindowsFileAssociations();
  if (process.platform === 'linux' && app.isPackaged && process.env.APPIMAGE) {
    registerLinuxHandlers(process.env.APPIMAGE);
  }

  try {
    await initDb();
  } catch (err) {
    logger.main.error('Database init failed, deleting and retrying:', err);
    const dbFile = getDbPath();
    try {
      if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
    } catch {
      try {
        fs.renameSync(dbFile, `${dbFile}.old-${Date.now()}`);
      } catch {
        /* will retry next launch */
      }
    }
    try {
      if (fs.existsSync(dbFile + '.version')) fs.unlinkSync(dbFile + '.version');
    } catch {
      /* non-critical */
    }
    try {
      await initDb();
    } catch (retryErr) {
      logger.main.error('Database init failed on retry:', retryErr);
      dialog.showErrorBox(
        'X-Dispatch — Fatal Error',
        'Failed to initialize the database. Please restart the app or reinstall.\n\n' +
          String(retryErr)
      );
      app.quit();
      return;
    }
  }

  dataManager = getXPlaneDataManager();

  if (getCliFlags().resetCache) {
    try {
      logger.main.info('CLI --reset-cache: clearing cached data before init');
      dataManager.clearCache();
    } catch (err) {
      logger.main.error('Failed to clear cache from --reset-cache; continuing boot', err);
    }
  }

  if (isSetupComplete()) {
    const xplanePath = dataManager.getXPlanePath();
    logger.main.info(`X-Plane: ${xplanePath}`);
    cacheChecked = checkCache(dataManager);
  } else {
    logger.main.info('X-Plane: Not configured (first run)');
  }

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(['clipboard-read', 'clipboard-write'].includes(permission));
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CONTENT_SECURITY_POLICY],
      },
    });
  });

  // Last night's NAT track set stays on offer after a restart, until a new one is published.
  void import('./lib/flightplan/builder/oceanicTracks').then((tracks) => {
    tracks.configureOceanicTracksCache(path.join(app.getPath('userData'), 'nat-tracks.json'));
    tracks.loadOceanicTracksCache();
  });

  registerIpcHandlers();
  initRemoteAccess({
    rendererDir: path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}`),
    devServerUrl: MAIN_WINDOW_VITE_DEV_SERVER_URL || undefined,
    onClientDisconnected: (clientId) => {
      void getXPlaneModule().then(({ getXPlaneService }) =>
        getXPlaneService().unsubscribe(clientId)
      );
    },
    analytics: {
      track: (event, props) => analytics.track(event, props),
      recordTabletClients: (count) => analytics.recordTabletClients(count),
    },
  });
  initAssistantAccess({
    appVersion: app.getVersion(),
    getWindow: () => mainWindow,
    analytics: {
      track: (event, props) => analytics.track(event, props),
      recordAssistantUse: (toolCalls, clients) => analytics.recordAssistantUse(toolCalls, clients),
    },
  });
  mainWindow = createWindow();
  reportDisplay(mainWindow);

  // The FAA's helicopter procedures, once per cycle and by themselves (owner, 2026-11-25): a
  // heliport's procedures are then there when it is first opened. Started after the window is
  // up so it never delays the start; it does nothing when the cycle's file is already kept or
  // the FAA download is switched off.
  setTimeout(() => requestFaaCopter(true), FAA_COPTER_START_DELAY_MS);

  // Dev builds stay off the download host so HMR restarts do not hammer it.
  if (app.isPackaged) {
    setTimeout(() => {
      if (updateStatus.get().managed) initAutoUpdater();
      void checkForUpdatesNow();
    }, UPDATE_FIRST_CHECK_DELAY_MS);
  }

  if (process.platform === 'darwin' && app.dock) {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'assets', 'icon.png')
      : path.join(__dirname, '..', '..', 'assets', 'icon.png');
    app.dock.setIcon(iconPath);
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    void stopAutoRouteWorker();
    void stopBuildingsWorker();
    void stopTrafficModelsWorker();
    dataManager?.close();
    app.quit();
  }
  // On macOS, keep DB open since app stays running
});

app.on('before-quit', () => {
  isQuitting = true;
  // Windows keeps a dead icon next to the clock until the mouse passes over it otherwise.
  tray?.destroy();
  tray = null;
  // Synchronous: stores the session length for the next launch and never delays quitting.
  analytics.endSession();
  void stopRemoteAccess();
  void stopAssistantAccess();
  discordPresence.dispose();

  // Session summary
  const sessionDuration = Math.round((Date.now() - sessionStartTime) / 1000 / 60);
  logger.main.info('════════════════════════════════════════════════════════════════');
  logger.main.info(`Session ended - Duration: ${sessionDuration} minutes`);
  logger.main.info('════════════════════════════════════════════════════════════════');

  // Close DB when app is actually quitting (handles macOS Cmd+Q)
  void stopAutoRouteWorker();
  void stopBuildingsWorker();
  void stopTrafficModelsWorker();
  dataManager?.close();
});

app.on('activate', () => {
  // macOS can fire 'activate' (dock click) before whenReady resolves —
  // createWindow() touches `screen` via electron-window-state, which throws
  // until app is ready. Sentry X-DISPATCH-M.
  if (!app.isReady()) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.show();
    return;
  }
  // The flight strip may still be open; the main window comes back regardless.
  mainWindow = createWindow();
});
