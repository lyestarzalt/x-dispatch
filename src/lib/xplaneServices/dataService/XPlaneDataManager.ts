/**
 * X-Plane Data Manager
 * Unified manager for all X-Plane navigation and airport data
 */
import * as Sentry from '@sentry/electron/main';
import { eq } from 'drizzle-orm';
import * as fs from 'fs';
import { airports, aptFileMeta, closeDb, getDb, isDbReady } from '@/lib/db';
import { runwayEndsFromApt } from '@/lib/flightplan/builder/runways';
import { parseCIFP } from '@/lib/parsers/nav/cifpParser';
import { hasCopterChart, markFaaChartNames } from '@/lib/parsers/nav/faaChartIndex';
import {
  mergeAirportProcedures,
  resolveFaaCopterProcedures,
} from '@/lib/parsers/nav/faaCopterProcedures';
import { isIlsDme } from '@/lib/parsers/nav/navaidParser';
import {
  ResolvedAirportProcedures,
  enrichProceduresWithCoordinates,
} from '@/lib/parsers/nav/procedureCoordResolver';
import { boundsAroundPoint, distanceNm } from '@/lib/utils/geomath';
import logger from '@/lib/utils/logger';
import type { AirwaySegmentWithCoords } from '@/types/navigation';
import type {
  ATCController,
  ATCRole,
  AirportMetadata,
  Airspace,
  HoldingPattern,
  Navaid,
  NavaidType,
  Waypoint,
} from '@/types/navigation';
import type { Feet, NauticalMiles } from '@/types/units';
import {
  airportCodes,
  getAirportBreakdown,
  getAirportCount,
  getAirportFacts,
  getAirportName,
  getAirportsInBounds,
  getAllAirports as getAllAirportsFromDb,
  getDistinctCountries as getDistinctCountriesFromDb,
  hasAptFileChanges,
  syncAirportCache,
} from './airports';
import {
  getProcedureIndexCachePath,
  getStoredXPlaneVersion,
  getXPlanePath,
  setStoredXPlaneVersion,
  setXPlanePath,
} from './config';
import { NavDataSources, detectAllDataSources } from './cycleInfo';
import {
  checkMergedNavValidity,
  loadATCData,
  loadAirportMetadata,
  loadAirspaces,
  loadAirways,
  loadHoldingPatterns,
  loadNavaids,
  loadWaypoints,
} from './navdata';
import { selectAtcForAirport } from './navdata/atcSelect';
import { requestFaaCharts } from './navdata/faaChartDownload';
import { loadFaaChartIndex } from './navdata/faaChartIndexLoader';
import { faaCopterForAirport, requestFaaCopter } from './navdata/faaCopterDownload';
import {
  type NavDataType,
  checkNavCacheValidity,
  clearAllNavData,
  createSqlCoordResolver,
  getAirspaceCount,
  getAirspacesNearPoint as getAirspacesNearPointSql,
  getAirwayCount,
  getAirwaysByName,
  getAllAirspacesFromDb,
  getNavaidByIdRegion,
  getNavaidCount,
  getNavaidCountsByType,
  getNavaidNearestById,
  getNavaidsByAirport,
  getNavaidsByAirportRunway,
  getNavaidsInBounds,
  getWaypointByIdRegion,
  getWaypointCount,
  getWaypointNearestById,
  getWaypointsInBounds,
  searchNavaidsDb,
  searchWaypointsDb,
} from './navdata/navCache';
import {
  detectXPlanePaths,
  getAirspaceDataPath,
  getAirwayDataPath,
  getAptDataPath,
  getAptMetaDataPath,
  getAtcDataPath,
  getCifpPath,
  getFixDataPath,
  getHoldDataPath,
  getNavDataPath,
  validateXPlanePath,
} from './paths';
import { ProcedureIndex } from './procedureIndexCache';
import type {
  Airport,
  AirportProgressCallback,
  AirportSourceBreakdown,
  DataLoadStatus,
  LoadStatusFlags,
} from './types';
import { type XPlaneVersionInfo, detectXPlaneVersion, parseVersionString } from './versionDetector';

export type { Airport, AirportSourceBreakdown, DataLoadStatus } from './types';
export type { AirwaySegmentWithCoords } from '@/types/navigation';

export class XPlaneDataManager {
  private xplanePath: string | null = null;

  // In-memory data stores (small datasets that need complex filtering)
  // NOTE: navaids, waypoints, airspaces, and airways are now queried directly from SQLite
  private atcControllers: ATCController[] = [];
  private holdingPatterns: HoldingPattern[] = [];
  private airportMetadata: Map<string, AirportMetadata> = new Map();

  // Data sources info
  private dataSources: NavDataSources | null = null;

  private loadStatus: LoadStatusFlags = {
    airports: false,
    navaids: false,
    waypoints: false,
    airspaces: false,
    airways: false,
    atc: false,
    holds: false,
    aptMeta: false,
  };

  // Track airport source breakdown
  private airportSourceCounts: AirportSourceBreakdown = {
    globalAirports: 0,
    customScenery: 0,
    customSceneryPacks: 0,
  };

  /** Fires when a background rebuild of the procedure index lands; the airport list is then worth refetching. */
  onProcedureIndexReady: (() => void) | null = null;
  private readonly procedureIndex = new ProcedureIndex(
    getProcedureIndexCachePath(),
    undefined,
    () => this.onProcedureIndexReady?.()
  );

  constructor() {
    getDb();
  }

  /**
   * Initialize from SQLite cache (call on app start when setup is complete)
   * All nav data is now queried directly from SQLite
   */
  async initFromCache(): Promise<void> {
    const xplanePath = this.getXPlanePath();

    // Detect data sources (Navigraph vs X-Plane default)
    // This is needed even when loading from cache to show correct source in settings
    if (xplanePath) {
      this.dataSources = detectAllDataSources(xplanePath);
      logger.data.info(
        `Data sources: ${this.dataSources.global.source}${this.dataSources.global.cycle ? ` (AIRAC ${this.dataSources.global.cycle})` : ''}`
      );

      // Refresh X-Plane version in background (catches updates between sessions)
      this.detectAndStoreVersion(xplanePath).catch(() => {});
    }

    // Only trust cached airport data if no apt.dat files changed on disk.
    // If stale, leave airports unloaded so LoadingScreen triggers a full rebuild.
    const aptFilesChanged = xplanePath ? await hasAptFileChanges(xplanePath) : false;
    let airportCount = 0;
    if (!aptFilesChanged) {
      const breakdown = getAirportBreakdown();
      airportCount = breakdown.globalAirports + breakdown.customScenery;
      if (airportCount > 0) {
        this.airportSourceCounts = breakdown;
        this.loadStatus.airports = true;
      }
    } else {
      logger.data.info('Airport cache stale — will rebuild via loading screen');
    }

    // Only trust cached nav data if the resolved source file still matches
    // what was indexed (path, mtime, source). Installing or updating
    // Navigraph/custom data changes the resolved path or mtime; leaving the
    // flag false makes LoadingScreen trigger a real reload.
    const navChecks: Array<{
      dataType: NavDataType;
      flag: 'navaids' | 'waypoints' | 'airspaces' | 'airways';
      resolvePath: (xp: string) => string;
      getCount: () => number;
      /** Overrides the plain file check; navaids/waypoints also watch their pilot file. */
      checkValidity?: (xp: string) => ReturnType<typeof checkNavCacheValidity>;
    }> = [
      {
        dataType: 'navaids',
        flag: 'navaids',
        resolvePath: getNavDataPath,
        getCount: getNavaidCount,
        checkValidity: (xp) => checkMergedNavValidity(xp, 'navaids'),
      },
      {
        dataType: 'waypoints',
        flag: 'waypoints',
        resolvePath: getFixDataPath,
        getCount: getWaypointCount,
        checkValidity: (xp) => checkMergedNavValidity(xp, 'waypoints'),
      },
      {
        dataType: 'airspaces',
        flag: 'airspaces',
        resolvePath: getAirspaceDataPath,
        getCount: getAirspaceCount,
      },
      {
        dataType: 'airways',
        flag: 'airways',
        resolvePath: getAirwayDataPath,
        getCount: getAirwayCount,
      },
    ];

    const counts: Record<string, number> = {};
    let anyNavStale = false;
    for (const check of navChecks) {
      counts[check.flag] = check.getCount();
      if (counts[check.flag] === 0) continue;

      if (xplanePath) {
        const cacheCheck = check.checkValidity
          ? check.checkValidity(xplanePath)
          : checkNavCacheValidity(check.resolvePath(xplanePath), check.dataType);
        if (cacheCheck.needsReload) {
          anyNavStale = true;
          logger.data.info(
            `${check.dataType} cache stale (${cacheCheck.reason}) — will reload via loading screen`
          );
          continue;
        }
      }

      this.loadStatus[check.flag] = true;
    }

    logger.data.info(
      `Cache init: ${aptFilesChanged || anyNavStale ? 'STALE' : 'valid'}, ${airportCount} airports, ` +
        `${counts.navaids} navaids, ${counts.waypoints} waypoints, ${counts.airspaces} airspaces, ${counts.airways} airways`
    );

    // ATC, holdings and airport metadata are parsed fresh each session (no
    // SQLite cache). When every cache above is valid the loading screen skips
    // startLoading entirely, so load them here in the background.
    if (xplanePath && !aptFilesChanged && !anyNavStale) {
      void Promise.allSettled([
        this.loadATCDataInternal(xplanePath),
        this.loadHoldingPatternsInternal(xplanePath),
        this.loadAirportMetadataInternal(xplanePath),
      ]);
    }
  }

  /**
   * Get or auto-detect X-Plane path
   */
  getXPlanePath(): string | null {
    if (this.xplanePath) return this.xplanePath;

    const configPath = getXPlanePath();
    if (configPath) {
      this.xplanePath = configPath;
    }

    return this.xplanePath;
  }

  /**
   * Set X-Plane installation path
   */
  setXPlanePath(xplanePath: string): { success: boolean; errors: string[] } {
    const result = setXPlanePath(xplanePath);
    if (result.success) {
      this.xplanePath = xplanePath;
    }
    return result;
  }

  /**
   * Validate X-Plane path
   */
  validatePath(xplanePath: string): { valid: boolean; errors: string[] } {
    return validateXPlanePath(xplanePath);
  }

  /**
   * Auto-detect X-Plane installations
   */
  detectInstallations(): string[] {
    return detectXPlanePaths();
  }

  /**
   * Detect and store data sources (Navigraph vs X-Plane default)
   */
  detectDataSources(xplanePath: string): void {
    this.xplanePath = xplanePath;
    this.dataSources = detectAllDataSources(xplanePath);
  }

  /**
   * Detect X-Plane version and store it in config.
   * Non-blocking — logs warnings but never throws.
   */
  async detectAndStoreVersion(xplanePath: string): Promise<void> {
    try {
      const info = await detectXPlaneVersion(xplanePath);
      if (info) {
        setStoredXPlaneVersion(info);
        Sentry.setTag('xplane.version', info.raw);
        logger.data.info(`X-Plane version: ${info.raw}${info.isSteam ? ' (Steam)' : ''}`);
      }
    } catch (err) {
      logger.data.warn('Failed to detect X-Plane version', err);
    }
  }

  /**
   * Get the stored X-Plane version info (from config.json)
   */
  getXPlaneVersion(): XPlaneVersionInfo | null {
    const stored = getStoredXPlaneVersion();
    if (!stored) return null;
    const parsed = parseVersionString(stored.version);
    if (!parsed) return null;
    return { ...parsed, isSteam: stored.isSteam };
  }

  /**
   * Load all data from X-Plane installation
   */
  async loadAll(xplanePath?: string): Promise<DataLoadStatus> {
    const pathToUse = xplanePath || this.getXPlanePath();

    if (!pathToUse) {
      throw new Error('X-Plane path not configured. Use setXPlanePath() first.');
    }

    const validation = validateXPlanePath(pathToUse);
    if (!validation.valid) {
      throw new Error(`Invalid X-Plane path: ${validation.errors.join(', ')}`);
    }

    this.xplanePath = pathToUse;

    // Detect data sources first
    this.dataSources = detectAllDataSources(pathToUse);

    const startTime = Date.now();
    logger.data.info(`Loading X-Plane data from: ${pathToUse}`);
    Sentry.addBreadcrumb({ category: 'data', message: 'Data load started', level: 'info' });

    // Load all data in parallel (core data)
    const results = await Promise.allSettled([
      this.syncAirportCacheInternal(pathToUse),
      this.loadNavaidsInternal(pathToUse),
      this.loadWaypointsInternal(pathToUse),
      this.loadAirspacesInternal(pathToUse),
      this.loadAirwaysInternal(pathToUse),
    ]);

    // Log any failures
    const names = ['airports', 'navaids', 'waypoints', 'airspaces', 'airways'];
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        logger.data.warn(`Failed to load ${names[index]}: ${result.reason}`);
      }
    });

    // Load optional/new data types (non-blocking)
    await Promise.allSettled([
      this.loadATCDataInternal(pathToUse),
      this.loadHoldingPatternsInternal(pathToUse),
      this.loadAirportMetadataInternal(pathToUse),
    ]);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const status = this.getStatus();
    logger.data.info(
      `Loaded in ${elapsed}s: ${status.airports.count} airports, ${status.navaids.count} navaids, ${status.waypoints.count} waypoints`
    );
    Sentry.addBreadcrumb({
      category: 'data',
      message: `Data load finished in ${elapsed}s`,
      level: 'info',
      data: {
        airports: status.airports.count,
        navaids: status.navaids.count,
        waypoints: status.waypoints.count,
      },
    });

    return status;
  }

  // ==================== Internal Load Methods ====================

  private async syncAirportCacheInternal(
    xplanePath: string,
    onProgress?: AirportProgressCallback
  ): Promise<void> {
    const result = await syncAirportCache(xplanePath, onProgress);
    this.airportSourceCounts = result.breakdown;
    this.loadStatus.airports = true;
  }

  private async loadNavaidsInternal(xplanePath: string): Promise<void> {
    const result = await loadNavaids(xplanePath);
    // Data is stored in SQLite, no need to keep in memory
    this.loadStatus.navaids = result.loaded;
  }

  private async loadWaypointsInternal(xplanePath: string): Promise<void> {
    const result = await loadWaypoints(xplanePath);
    // Data is stored in SQLite, no need to keep in memory
    this.loadStatus.waypoints = result.loaded;
  }

  private async loadAirspacesInternal(xplanePath: string): Promise<void> {
    const result = await loadAirspaces(xplanePath);
    // Airspaces are stored in SQLite, queried directly (consistent with navaids/waypoints)
    this.loadStatus.airspaces = result.loaded;
    logger.data.info(`Loaded ${result.count} airspaces to SQLite`);
  }

  private async loadAirwaysInternal(xplanePath: string): Promise<void> {
    const result = await loadAirways(xplanePath);
    // Airways are stored in SQLite, queried on-demand for flight plans
    this.loadStatus.airways = result.loaded;
    logger.data.info(`Loaded ${result.count} airways to SQLite`);
  }

  private async loadATCDataInternal(xplanePath: string): Promise<void> {
    const result = await loadATCData(xplanePath);
    this.atcControllers = result.data;
    this.loadStatus.atc = result.loaded;
  }

  private async loadHoldingPatternsInternal(xplanePath: string): Promise<void> {
    const result = await loadHoldingPatterns(xplanePath);
    this.holdingPatterns = result.data;
    this.loadStatus.holds = result.loaded;
  }

  private async loadAirportMetadataInternal(xplanePath: string): Promise<void> {
    const result = await loadAirportMetadata(xplanePath);
    this.airportMetadata = result.data;
    this.loadStatus.aptMeta = result.loaded;
  }

  // ==================== Public Individual Load Methods ====================

  async rebuildAirportCache(
    xplanePath?: string,
    onProgress?: AirportProgressCallback
  ): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.syncAirportCacheInternal(pathToUse, onProgress);
  }

  async loadNavaidsOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadNavaidsInternal(pathToUse);
  }

  async loadWaypointsOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadWaypointsInternal(pathToUse);
  }

  async loadAirspacesOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadAirspacesInternal(pathToUse);
  }

  async loadAirwaysOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadAirwaysInternal(pathToUse);
  }

  async loadATCDataOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadATCDataInternal(pathToUse);
  }

  async loadHoldingPatternsOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadHoldingPatternsInternal(pathToUse);
  }

  async loadAirportMetadataOnly(xplanePath?: string): Promise<void> {
    const pathToUse = xplanePath || this.xplanePath;
    if (!pathToUse) throw new Error('X-Plane path not set');
    this.xplanePath = pathToUse;
    await this.loadAirportMetadataInternal(pathToUse);
  }

  // ==================== Query Methods ====================

  /**
   * Get all airports using database
   */
  /**
   * Every airport with its procedures flag. One Sentry transaction per call, so
   * a slow airport list shows up per platform and release instead of only as a
   * user report.
   */
  getAllAirports(): Promise<Airport[]> {
    return Sentry.startSpan(
      { name: 'airports.list', op: 'data.load', forceTransaction: true },
      async (span) => {
        const xplanePath = this.getXPlanePath();
        if (!xplanePath) return getAllAirportsFromDb();

        const start = Date.now();
        const procedureIcaos = await this.procedureIndex.get(xplanePath);
        const indexMs = Date.now() - start;
        span.setAttribute('cifp.index_ms', indexMs);
        span.setAttribute('cifp.cached', procedureIcaos !== null);

        // The index is being rebuilt in the background when it is null. Every
        // airport passes the procedures filter until it lands, rather than an
        // empty map; the airports-updated refetch brings the real flags.
        const airports = procedureIcaos
          ? getAllAirportsFromDb(procedureIcaos)
          : getAllAirportsFromDb().map((airport) => ({ ...airport, hasProcedures: true }));
        logger.data.info(
          procedureIcaos
            ? `CIFP procedure index: ${procedureIcaos.size} airports in ${indexMs}ms`
            : 'CIFP procedure index is being rebuilt; serving airports without it'
        );
        // One wide log per launch: the startup numbers, queryable per release and platform.
        Sentry.logger.info('Airport list served', {
          airports: airports.length,
          cifp_cached: procedureIcaos !== null,
          cifp_index_ms: indexMs,
          since_process_start_ms: Math.round(process.uptime() * 1000),
        });
        return airports;
      }
    );
  }

  /**
   * Get airports inside a lat/lon bounding box (database query)
   */
  getAirportsInBounds(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number
  ): Array<{ icao: string; name: string; lat: number; lon: number }> {
    return getAirportsInBounds(minLat, maxLat, minLon, maxLon);
  }

  getAirportName(icao: string): string | null {
    return getAirportName(icao);
  }

  getAirportFacts(icao: string): { elevationFt: Feet | null; country: string | null } | null {
    return getAirportFacts(icao);
  }

  /**
   * Get distinct country names from loaded airports
   */
  getDistinctCountries(): string[] {
    return getDistinctCountriesFromDb();
  }

  /**
   * Get airport data by ICAO
   */
  getAirportData(icao: string): { data: string; sourceFile: string } | null {
    const db = getDb();
    const result = db
      .select({ data: airports.data, sourceFile: airports.sourceFile })
      .from(airports)
      .where(eq(airports.icao, airportCodes().header(icao)))
      .get();

    if (!result?.data) return null;
    return { data: result.data, sourceFile: result.sourceFile ?? '' };
  }

  /**
   * Get airport coordinates by ICAO
   */
  getAirportCoordinates(icao: string): { lat: number; lon: number } | null {
    const db = getDb();
    const result = db
      .select({ lat: airports.lat, lon: airports.lon })
      .from(airports)
      .where(eq(airports.icao, airportCodes().header(icao)))
      .get();

    return result ? { lat: result.lat, lon: result.lon } : null;
  }

  /**
   * Field elevation in feet from apt.dat, or null for an unknown airport. Also
   * null once the database is closed: on Windows closing the window closes it
   * while a route request can still be waiting on the oceanic tracks.
   */
  getAirportElevation(icao: string): Feet | null {
    if (!isDbReady()) return null;
    const result = getDb()
      .select({ elevation: airports.elevation })
      .from(airports)
      .where(eq(airports.icao, airportCodes().header(icao)))
      .get();
    return result?.elevation ?? null;
  }

  /**
   * Get airport procedures (CIFP) with resolved coordinates
   * Uses SQL-based coordinate resolver for memory efficiency
   */
  getAirportProcedures(airportId: string): ResolvedAirportProcedures | null {
    const xplanePath = this.getXPlanePath();
    if (!xplanePath) return null;

    // Navigation data files an airport under X-Plane's code (CAT5), rarely under
    // its apt.dat header ID (AT5): take whichever has a file (GitHub #523).
    const ids = airportCodes().forms(airportId);
    const icao =
      ids.find((id) => fs.existsSync(getCifpPath(xplanePath, id))) ?? ids[0] ?? airportId;

    // A heliport has no CIFP file of its own; its procedures, if any, are the FAA's (below).
    const cifpPath = getCifpPath(xplanePath, icao);
    const hasCifp = fs.existsSync(cifpPath);

    try {
      // Get airport coordinates for proximity-based fallback
      const airportCoords = this.getAirportCoordinates(icao);

      // Extract runway ends from airport data for runway waypoint resolution (RW09, RW27L, etc.)
      // `airports.data` is the raw apt.dat text, not JSON - runwayEndsFromApt reads it directly,
      // the same parser already used for SID runway geometry.
      const airportDataResult = this.getAirportData(icao);
      const runwayEnds = airportDataResult ? runwayEndsFromApt(airportDataResult.data) : [];

      // Create SQL-based resolver (queries SQLite directly, no memory arrays)
      const resolver = createSqlCoordResolver({
        airportLat: airportCoords?.lat,
        airportLon: airportCoords?.lon,
        maxFallbackDistanceNm: 500,
        runwayEnds,
      });

      // Enrich procedures with resolved coordinates
      let enriched = hasCifp
        ? enrichProceduresWithCoordinates(
            parseCIFP(fs.readFileSync(cifpPath, 'utf-8'), icao),
            resolver
          )
        : null;

      // US procedure labels from the FAA's chart list: OBSTACLE, RNAV, ILS OR LOC. The first US
      // airport of a cycle starts the download; its procedures get the labels once it is in.
      requestFaaCharts(icao);
      const chartIndex = loadFaaChartIndex();

      // Helicopter procedures, which X-Plane's data lacks, from the FAA's coded procedures.
      // The app fetches them at start; an airport with a COPTER chart asks again in case that
      // failed, and they join the list once the download is in.
      requestFaaCopter(chartIndex ? hasCopterChart(chartIndex, icao) : false);
      const copter = faaCopterForAirport(icao);
      if (copter) {
        enriched = mergeAirportProcedures(
          enriched,
          resolveFaaCopterProcedures(icao, copter, resolver)
        );
      }
      if (!enriched) return null;
      if (chartIndex) markFaaChartNames(enriched, chartIndex, icao);

      // Log resolution stats for debugging
      let total = 0;
      let resolved = 0;
      const countProcs = (procs: typeof enriched.sids) => {
        for (const p of procs) {
          for (const wp of p.waypoints) {
            total++;
            if (wp.resolved) resolved++;
          }
        }
      };
      countProcs(enriched.sids);
      countProcs(enriched.stars);
      countProcs(enriched.approaches);

      if (total > 0) {
        logger.debug(
          `Procedures for ${icao}: ${resolved}/${total} waypoints resolved (${Math.round((100 * resolved) / total)}%)`
        );
      }

      return enriched;
    } catch (err) {
      logger.error(`Failed to load procedures for ${icao}`, err);
      return null;
    }
  }

  /**
   * Get navaids within radius (uses SQLite bounds query)
   */
  getNavaidsInRadius(
    lat: number,
    lon: number,
    radiusNm: NauticalMiles,
    types?: NavaidType[]
  ): Navaid[] {
    const { minLat, maxLat, minLon, maxLon } = boundsAroundPoint(lat, lon, radiusNm);

    // Query SQLite with bounds
    const results = getNavaidsInBounds(minLat, maxLat, minLon, maxLon, types);

    // Filter by actual distance (bounds is a square, we want a circle)
    return results.filter((n) => distanceNm(lat, lon, n.latitude, n.longitude) <= radiusNm);
  }

  /**
   * Get VORs within radius
   */
  getVORsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['VOR', 'VORTAC', 'VOR-DME']);
  }

  /**
   * Get NDBs within radius
   */
  getNDBsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['NDB']);
  }

  /**
   * Get DMEs within radius
   */
  getDMEsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    // ILS DMEs sit on the LOC antenna and belong to the ILS symbol, not here.
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['DME', 'TACAN']).filter(
      (n) => !isIlsDme(n)
    );
  }

  /**
   * Get ILS/LOC within radius
   */
  getILSInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    // TODO: 3D glide slope visualization disabled — needs proper planning before re-enabling.
    // Add 'GS' to the array below to feed GS navaids into ILSLayer's fill-extrusion ramp.
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['ILS', 'LOC']);
  }

  /**
   * Get glideslopes within radius
   */
  getGlideSlopesInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['GS']);
  }

  /**
   * Get markers within radius
   */
  getMarkersInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['OM', 'MM', 'IM']);
  }

  /**
   * Get all ILS components within radius
   */
  getILSComponentsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['ILS', 'LOC', 'GS', 'OM', 'MM', 'IM']);
  }

  /**
   * Get approach aids within radius
   */
  getApproachAidsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Navaid[] {
    return this.getNavaidsInRadius(lat, lon, radiusNm, ['FPAP', 'GLS', 'LTP', 'FTP']);
  }

  /**
   * Get approach navaids by airport (uses SQLite query)
   */
  getApproachNavaidsByAirport(airportIcao: string): Navaid[] {
    return this.byNavId(airportIcao, (id) => getNavaidsByAirport(id));
  }

  /**
   * A lookup in the navigation data, which files an airport under X-Plane's
   * code and now and then under its apt.dat header ID: the first that answers.
   */
  private byNavId<T>(airportId: string, lookup: (id: string) => T[]): T[] {
    for (const id of airportCodes().forms(airportId)) {
      const found = lookup(id);
      if (found.length > 0) return found;
    }
    return [];
  }

  /**
   * Get approach navaids by runway (uses SQLite query)
   */
  getApproachNavaidsByRunway(airportIcao: string, runway: string): Navaid[] {
    return this.byNavId(airportIcao, (id) => getNavaidsByAirportRunway(id, runway));
  }

  /**
   * Get waypoints within radius (uses SQLite bounds query)
   */
  getWaypointsInRadius(lat: number, lon: number, radiusNm: NauticalMiles): Waypoint[] {
    const { minLat, maxLat, minLon, maxLon } = boundsAroundPoint(lat, lon, radiusNm);

    // Query SQLite with bounds
    const results = getWaypointsInBounds(minLat, maxLat, minLon, maxLon);

    // Filter by actual distance (bounds is a square, we want a circle)
    return results.filter((w) => distanceNm(lat, lon, w.latitude, w.longitude) <= radiusNm);
  }

  // ==========================================================================
  // Bounds-Based Queries (SQLite Direct - More Efficient)
  // ==========================================================================

  /**
   * Get navaids within geographic bounds (uses SQLite directly)
   * Much more efficient than loading all into memory
   */
  getNavaidsInBoundsSql(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number,
    types?: string[],
    limit?: number
  ): Navaid[] {
    return getNavaidsInBounds(minLat, maxLat, minLon, maxLon, types, limit);
  }

  /**
   * Get waypoints within geographic bounds (uses SQLite directly)
   */
  getWaypointsInBoundsSql(
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number,
    limit?: number
  ): Waypoint[] {
    return getWaypointsInBounds(minLat, maxLat, minLon, maxLon, limit);
  }

  /**
   * Resolve a waypoint ID to coordinates using SQLite
   * For flight plan entry - no need to load all waypoints
   */
  resolveWaypointCoords(
    waypointId: string,
    region?: string,
    airportLat?: number,
    airportLon?: number
  ): { latitude: number; longitude: number } | null {
    // Try exact match with region if provided
    if (region) {
      const exact = getWaypointByIdRegion(waypointId, region);
      if (exact) return { latitude: exact.latitude, longitude: exact.longitude };
    }

    // Fallback: find nearest to airport if coords provided
    if (airportLat !== undefined && airportLon !== undefined) {
      const nearest = getWaypointNearestById(waypointId, airportLat, airportLon, 500);
      if (nearest) return { latitude: nearest.latitude, longitude: nearest.longitude };
    }

    return null;
  }

  /**
   * Resolve a navaid ID to coordinates using SQLite
   */
  resolveNavaidCoords(
    navaidId: string,
    region?: string,
    airportLat?: number,
    airportLon?: number
  ): { latitude: number; longitude: number; type: string } | null {
    // Try exact match with region if provided
    if (region) {
      const exact = getNavaidByIdRegion(navaidId, region);
      if (exact) return { latitude: exact.latitude, longitude: exact.longitude, type: exact.type };
    }

    // Fallback: find nearest to airport if coords provided
    if (airportLat !== undefined && airportLon !== undefined) {
      const nearest = getNavaidNearestById(navaidId, airportLat, airportLon, 500);
      if (nearest)
        return { latitude: nearest.latitude, longitude: nearest.longitude, type: nearest.type };
    }

    return null;
  }

  /**
   * Create a SQL-based procedure coord resolver
   * Use this instead of the in-memory resolver for better memory efficiency
   */
  createSqlCoordResolver(airportLat?: number, airportLon?: number) {
    return createSqlCoordResolver({ airportLat, airportLon, maxFallbackDistanceNm: 500 });
  }

  /**
   * Get all airspaces (uses SQLite query)
   */
  getAllAirspaces(): Airspace[] {
    return getAllAirspacesFromDb();
  }

  /**
   * Get airspaces near a point (uses SQLite bounds query)
   * Consistent with getNavaidsInRadius pattern
   */
  getAirspacesNearPoint(lat: number, lon: number, radiusNm = 50): Airspace[] {
    return getAirspacesNearPointSql(lat, lon, radiusNm);
  }

  /**
   * Get airway segments by name (for flight plan route expansion)
   * Queries SQLite directly, resolves coordinates for each segment
   */
  getAirwaySegments(airwayName: string): AirwaySegmentWithCoords[] {
    const segments = getAirwaysByName(airwayName);
    const results: AirwaySegmentWithCoords[] = [];

    for (const segment of segments) {
      const fromCoords = this.resolveFixCoordsSql(segment.fromFix, segment.fromRegion);
      const toCoords = this.resolveFixCoordsSql(segment.toFix, segment.toRegion);

      if (!fromCoords || !toCoords) continue;

      results.push({
        name: segment.name,
        fromFix: segment.fromFix,
        toFix: segment.toFix,
        fromLat: fromCoords.lat,
        fromLon: fromCoords.lon,
        toLat: toCoords.lat,
        toLon: toCoords.lon,
        isHigh: segment.isHigh,
        baseFl: segment.baseFl,
        topFl: segment.topFl,
      });
    }

    return results;
  }

  /**
   * Resolve a fix ID to coordinates using SQL queries
   * Used for airway and holding pattern coordinate resolution
   */
  private resolveFixCoordsSql(
    fixId: string,
    fixRegion: string
  ): { lat: number; lon: number } | null {
    // Try waypoint first (most fixes are waypoints)
    const wp = getWaypointByIdRegion(fixId, fixRegion);
    if (wp) return { lat: wp.latitude, lon: wp.longitude };

    // Try navaid
    const nav = getNavaidByIdRegion(fixId, fixRegion);
    if (nav) return { lat: nav.latitude, lon: nav.longitude };

    // Fallback: try without region (less specific)
    const wpAny = getWaypointNearestById(fixId, 0, 0, 99999);
    if (wpAny) return { lat: wpAny.latitude, lon: wpAny.longitude };

    const navAny = getNavaidNearestById(fixId, 0, 0, 99999);
    if (navAny) return { lat: navAny.latitude, lon: navAny.longitude };

    return null;
  }

  // ==================== ATC & Holdings Query Methods ====================

  /**
   * Get ATC controller by facility ID
   */
  getATCByFacility(facilityId: string): ATCController | null {
    return (
      this.atcControllers.find((c) => c.facilityId.toUpperCase() === facilityId.toUpperCase()) ||
      null
    );
  }

  /**
   * Get ATC controllers by role
   */
  getATCByRole(role: ATCRole): ATCController[] {
    return this.atcControllers.filter((c) => c.role === role);
  }

  /**
   * Get all ATC controllers
   */
  getAllATCControllers(): ATCController[] {
    return this.atcControllers;
  }

  /**
   * The facilities relevant to one airport: explicit ICAO links, sector
   * polygons containing it, then same-region polygon-less centres.
   */
  getATCForAirport(icao: string, lat: number, lon: number): ATCController[] {
    return selectAtcForAirport(this.atcControllers, icao, lat, lon);
  }

  /**
   * Search ATC controllers
   */
  searchATCControllers(query: string): ATCController[] {
    const upperQuery = query.toUpperCase();
    return this.atcControllers.filter(
      (c) =>
        c.name.toUpperCase().includes(upperQuery) || c.facilityId.toUpperCase().includes(upperQuery)
    );
  }

  /**
   * Get holding patterns for a fix
   */
  getHoldingPatternsForFix(fixId: string): HoldingPattern[] {
    const upperFixId = fixId.toUpperCase();
    return this.holdingPatterns.filter((p) => p.fixId.toUpperCase() === upperFixId);
  }

  /**
   * Get holding patterns for an airport
   */
  getHoldingPatternsForAirport(icao: string): HoldingPattern[] {
    const ids = new Set(airportCodes().forms(icao));
    return this.holdingPatterns.filter((p) => ids.has(p.airport.toUpperCase()));
  }

  /**
   * Get all holding patterns
   */
  getAllHoldingPatterns(): HoldingPattern[] {
    return this.holdingPatterns;
  }

  /**
   * Get holding patterns with resolved coordinates for map rendering
   * Uses SQL lookups for coordinate resolution
   */
  getAllHoldingPatternsWithCoords(): (HoldingPattern & { latitude: number; longitude: number })[] {
    const result: (HoldingPattern & { latitude: number; longitude: number })[] = [];

    for (const hold of this.holdingPatterns) {
      const coords = this.resolveFixCoordsSql(hold.fixId, hold.fixRegion);
      if (coords) {
        result.push({
          ...hold,
          latitude: coords.lat,
          longitude: coords.lon,
        });
      }
    }

    return result;
  }

  // ==================== Airport Metadata Query Methods ====================

  /**
   * Get airport metadata by ICAO
   */
  getAirportMetadata(icao: string): AirportMetadata | null {
    for (const id of airportCodes().forms(icao)) {
      const meta = this.airportMetadata.get(id);
      if (meta) return meta;
    }
    return null;
  }

  /**
   * Get transition altitude for an airport
   */
  getTransitionAltitude(icao: string): number | null {
    return this.getAirportMetadata(icao)?.transitionAlt || null;
  }

  /**
   * Get transition level for an airport
   */
  getTransitionLevel(icao: string): string | null {
    return this.getAirportMetadata(icao)?.transitionLevel || null;
  }

  /**
   * Get data sources information
   */
  getDataSources(): NavDataSources | null {
    return this.dataSources;
  }

  // ==================== Search Methods ====================

  /**
   * Search navaids by ID/name (uses SQLite queries)
   */
  searchNavaids(
    query: string,
    limit = 20
  ): Array<{
    type: string;
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    frequency?: number;
  }> {
    const results: Array<{
      type: string;
      id: string;
      name: string;
      latitude: number;
      longitude: number;
      frequency?: number;
    }> = [];

    // Search navaids using SQL
    const navaids = searchNavaidsDb(query, limit);
    for (const nav of navaids) {
      results.push({
        type: ['ILS', 'LOC', 'GS'].includes(nav.type)
          ? 'ILS'
          : nav.type === 'NDB'
            ? 'NDB'
            : ['DME', 'TACAN'].includes(nav.type)
              ? 'DME'
              : 'VOR',
        id: nav.id,
        name: nav.name,
        latitude: nav.latitude,
        longitude: nav.longitude,
        frequency: nav.frequency,
      });
    }

    // Search waypoints if needed
    if (results.length < limit) {
      const remaining = limit - results.length;
      const waypoints = searchWaypointsDb(query, remaining);
      for (const wp of waypoints) {
        results.push({
          type: 'WAYPOINT',
          id: wp.id,
          name: wp.description || wp.id,
          latitude: wp.latitude,
          longitude: wp.longitude,
        });
      }
    }

    return results;
  }

  /**
   * Get navaid counts by type (uses SQLite query)
   */
  getNavaidCountsByType(): Record<string, number> {
    return getNavaidCountsByType();
  }

  // ==================== Status Methods ====================

  /**
   * Get data load status
   */
  getStatus(): DataLoadStatus {
    let airportCount = 0;
    // Only report count when airports are verified loaded — prevents
    // LoadingScreen from skipping rebuild when cache is stale
    if (this.loadStatus.airports) {
      try {
        airportCount = getAirportCount();
      } catch {
        // Database not initialized yet
      }
    }

    const xp = this.xplanePath;

    // Build airport source description. The pack count comes from the last
    // sync's breakdown rather than a disk scan — status is polled often and
    // must stay cheap.
    let airportSource: string | null = null;
    if (xp) {
      const customCount = this.airportSourceCounts.customSceneryPacks;
      const globalPath = getAptDataPath(xp);
      if (customCount > 0) {
        airportSource = `${globalPath} + ${customCount} Custom Scenery`;
      } else {
        airportSource = globalPath;
      }
    }

    // Status can be requested before initDb() completes (e.g. cold-start
    // renderer poll). The count helpers throw "Database not initialized"
    // in that window — fall back to 0 rather than letting the IPC handler
    // crash. Sentry X-DISPATCH-Y.
    const dbReady = isDbReady();

    return {
      xplanePath: xp,
      pathValid: xp ? validateXPlanePath(xp).valid : false,
      airports: {
        loaded: this.loadStatus.airports,
        count: airportCount,
        source: airportSource,
        breakdown: this.airportSourceCounts,
      },
      // Counts are only reported once verified loaded — same reasoning as
      // airports above: a stale cache must not let LoadingScreen skip the
      // rebuild.
      navaids: {
        loaded: this.loadStatus.navaids,
        count: dbReady && this.loadStatus.navaids ? getNavaidCount() : 0,
        byType: dbReady && this.loadStatus.navaids ? this.getNavaidCountsByType() : {},
        source: xp ? getNavDataPath(xp) : null,
      },
      waypoints: {
        loaded: this.loadStatus.waypoints,
        count: dbReady && this.loadStatus.waypoints ? getWaypointCount() : 0,
        source: xp ? getFixDataPath(xp) : null,
      },
      airspaces: {
        loaded: this.loadStatus.airspaces,
        count: dbReady && this.loadStatus.airspaces ? getAirspaceCount() : 0,
        source: xp ? getAirspaceDataPath(xp) : null,
      },
      airways: {
        loaded: this.loadStatus.airways,
        count: dbReady && this.loadStatus.airways ? getAirwayCount() : 0,
        source: xp ? getAirwayDataPath(xp) : null,
      },
      atc: this.loadStatus.atc
        ? {
            loaded: true,
            count: this.atcControllers.length,
            source: xp ? getAtcDataPath(xp) : null,
          }
        : null,
      holds: this.loadStatus.holds
        ? {
            loaded: true,
            count: this.holdingPatterns.length,
            source: xp ? getHoldDataPath(xp) : null,
          }
        : null,
      aptMeta: this.loadStatus.aptMeta
        ? {
            loaded: true,
            count: this.airportMetadata.size,
            source: xp ? getAptMetaDataPath(xp) : null,
          }
        : null,
      sources: this.dataSources,
    };
  }

  /**
   * Clear all loaded data
   */
  clear(): void {
    // Reset cached path so it's re-read from config on next access
    this.xplanePath = null;

    // Clear in-memory data (small datasets only)
    this.atcControllers = [];
    this.holdingPatterns = [];
    this.airportMetadata = new Map();
    this.dataSources = null;
    this.loadStatus = {
      airports: false,
      navaids: false,
      waypoints: false,
      airspaces: false,
      airways: false,
      atc: false,
      holds: false,
      aptMeta: false,
    };

    // Clear database tables
    const db = getDb();
    db.delete(airports).run();
    db.delete(aptFileMeta).run();
    // Note: navaids/waypoints/airspaces/airways tables are cleared by navCache when reloading
  }

  /**
   * Clear all cached data (airports + nav data) to force a full reload
   */
  clearCache(): void {
    logger.data.info('Clearing all cached data...');

    // Clear in-memory data
    this.clear();

    // Clear all nav data from database (navaids, waypoints, airways, airspaces)
    clearAllNavData();

    logger.data.info('Cache cleared successfully');
  }

  /**
   * Close database connection
   */
  close(): void {
    closeDb();
  }
}

// Singleton instance
let instance: XPlaneDataManager | null = null;

export function getXPlaneDataManager(): XPlaneDataManager {
  if (!instance) {
    instance = new XPlaneDataManager();
  }
  return instance;
}
