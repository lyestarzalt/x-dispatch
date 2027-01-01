/**
 * Airport Cache
 * SQLite caching for parsed airport data.
 * Tracks file modification times to invalidate cache when apt.dat files change.
 */
import { and, count, eq, getTableColumns, gte, like, lte, notInArray, sql } from 'drizzle-orm';
import * as fs from 'fs';
import { type SurfaceKind, surfaceKind } from '@/lib/airports/surface';
import { type AirportCodes, NO_AIRPORT_CODES, buildAirportCodes } from '@/lib/airports/xplaneCode';
import { airports, airportsCustom, aptFileMeta, getDb } from '@/lib/db';
import logger from '@/lib/utils/logger';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type { Feet } from '@/types/units';
import { getXPlanePath } from '../config';
import { getCifpPath } from '../paths';
import type {
  Airport,
  AirportScenery,
  AirportSourceBreakdown,
  AptFileInfo,
  CacheCheckResult,
  ParsedAirportEntry,
} from '../types';

// ============================================================================
// File Metadata Operations
// ============================================================================

/** `getFileMtime` without blocking the main process on the stat. */
export async function readFileMtime(filePath: string): Promise<number | null> {
  try {
    const stat = await fs.promises.stat(filePath);
    return Math.floor(stat.mtimeMs);
  } catch {
    return null;
  }
}

/**
 * Bump when the scanner starts storing something differently, so caches
 * written by an older build are rebuilt on the next start. The version is
 * kept in the file-metadata table under a path no apt.dat can have.
 *
 * 2: country row normalised to one name per ISO code.
 * 3: widest stand code (1301 rows) stored per airport.
 * 4: an airport's surface is its best runway's by kind, X-Plane 12 shades included.
 * 5: `1302 icao_code` and `local_code` stored, for the code X-Plane knows the airport by.
 */
export const SCANNER_VERSION = 5;
export const SCANNER_META_PATH = '#scanner';

/**
 * Get stored file metadata from database. The scanner version row is not a
 * file and is left out.
 */
export function getStoredFileMeta(): Map<string, number> {
  const db = getDb();
  const stored = db.select().from(aptFileMeta).all();
  const map = new Map<string, number>();
  for (const row of stored) {
    if (row.path === SCANNER_META_PATH) continue;
    map.set(row.path, row.mtime);
  }
  return map;
}

function getStoredScannerVersion(): number | undefined {
  const row = getDb()
    .select({ mtime: aptFileMeta.mtime })
    .from(aptFileMeta)
    .where(eq(aptFileMeta.path, SCANNER_META_PATH))
    .get();
  return row?.mtime;
}

/**
 * Compare apt.dat files on disk against stored metadata (path + mtime).
 * Returns which files are new, changed, or deleted since last load.
 */
export function detectAptFileChanges(currentFiles: AptFileInfo[]): CacheCheckResult {
  const stored = getStoredFileMeta();

  const changedFiles: string[] = [];
  const newFiles: string[] = [];
  const deletedFiles: string[] = [];

  const currentPaths = new Set(currentFiles.map((f) => f.path));

  // Check for changed or new files
  for (const file of currentFiles) {
    const storedMtime = stored.get(file.path);
    if (storedMtime === undefined) {
      newFiles.push(file.path);
    } else if (storedMtime !== file.mtime) {
      changedFiles.push(file.path);
    }
  }

  // Check for deleted files
  for (const storedPath of stored.keys()) {
    if (!currentPaths.has(storedPath)) {
      deletedFiles.push(storedPath);
    }
  }

  // A cache from an older scanner is stale even when every file matches.
  const scannerChanged = stored.size > 0 && getStoredScannerVersion() !== SCANNER_VERSION;

  const needsReload =
    scannerChanged || changedFiles.length > 0 || newFiles.length > 0 || deletedFiles.length > 0;

  return { needsReload, changedFiles, newFiles, deletedFiles, scannerChanged };
}

/**
 * Update stored file metadata after successful load.
 *
 * Dedupes `files` by `path` before insert so a producer that emits the same
 * path twice (e.g. v1.8's Custom Scenery .lnk walker resolving to a folder
 * already covered by a sibling directory) doesn't trip the `apt_file_meta`
 * PRIMARY KEY constraint. The producer-side `findCustomSceneryAptFiles`
 * also dedupes, but this is the last line of defense so any future
 * producer can't reintroduce the bug. Last-write-wins on conflict.
 */
export function updateStoredFileMeta(
  files: AptFileInfo[],
  airportCounts: Map<string, number>
): void {
  const db = getDb();

  // Clear existing
  db.delete(aptFileMeta).run();

  // Dedup by path — `Map` keeps the last value per key, which matches
  // last-write-wins semantics if a future caller hands us conflicting
  // mtimes for the same path.
  const byPath = new Map<string, AptFileInfo>();
  for (const f of files) byPath.set(f.path, f);

  const entries = [...byPath.values()].map((f) => ({
    path: f.path,
    mtime: f.mtime,
    airportCount: airportCounts.get(f.path) ?? 0,
  }));
  entries.push({ path: SCANNER_META_PATH, mtime: SCANNER_VERSION, airportCount: 0 });

  db.insert(aptFileMeta).values(entries).run();
}

/**
 * Get the total stored airport count from previous load (for progress estimation)
 */
export function getStoredAirportCountEstimate(): number {
  const db = getDb();
  const rows = db.select({ airportCount: aptFileMeta.airportCount }).from(aptFileMeta).all();
  let total = 0;
  for (const row of rows) {
    total += row.airportCount ?? 0;
  }
  return total;
}

// ============================================================================
// Airport Database Operations
// ============================================================================

let codes: AirportCodes | null = null;

/**
 * Header IDs and the codes X-Plane shows for them, for the airports in the
 * database. Every lookup by ID goes through `.header()` so it takes either,
 * and every airport handed out carries `.shown()` (see `xplaneCode.ts`).
 * Worked out once and kept until the airports change.
 */
export function airportCodes(): AirportCodes {
  if (codes) return codes;
  try {
    const rows = getDb()
      .select({
        header: airports.icao,
        icaoCode: airports.icaoCode,
        faaCode: airports.faaCode,
        localCode: airports.localCode,
      })
      .from(airports)
      .all();
    // An empty table is a scan still running: answer, but look again next time.
    if (rows.length === 0) return NO_AIRPORT_CODES;
    const xplanePath = getXPlanePath();
    codes = buildAirportCodes(
      rows,
      xplanePath ? (id) => fs.existsSync(getCifpPath(xplanePath, id)) : undefined
    );
    logger.data.info(
      `Airport codes: ${codes.renamed} of ${rows.length} shown under X-Plane's code`
    );
    return codes;
  } catch (err) {
    logger.data.warn('Could not read the airport codes', err);
    return NO_AIRPORT_CODES;
  }
}

/** The airports changed: work the codes out again on the next lookup. */
export function forgetAirportCodes(): void {
  codes = null;
}

/**
 * Clear all airports from database (both global and custom)
 */
export function clearAirports(): void {
  forgetAirportCodes();
  const db = getDb();
  db.delete(airports).run();
  db.delete(airportsCustom).run();
}

/**
 * Clear only custom scenery airports
 */
export function clearCustomAirports(): void {
  const db = getDb();
  db.delete(airportsCustom).run();
}

/** A parsed airport as a row of either airport table (they share their columns). */
function toAirportRow(a: ParsedAirportEntry) {
  return {
    icao: a.icao,
    name: a.name,
    lat: a.lat,
    lon: a.lon,
    type: a.type,
    elevation: a.elevation,
    runwayCount: a.runwayCount,
    primarySurfaceType: a.primarySurfaceType,
    maxStandCode: a.maxStandCode,
    data: a.data,
    sourceFile: a.sourceFile,
    city: a.city,
    country: a.country,
    iataCode: a.iataCode,
    faaCode: a.faaCode,
    icaoCode: a.icaoCode,
    localCode: a.localCode,
    regionCode: a.regionCode,
    state: a.state,
    transitionAlt: a.transitionAlt,
    transitionLevel: a.transitionLevel,
    towerServiceType: a.towerServiceType,
    driveOnLeft: a.driveOnLeft,
    guiLabel: a.guiLabel,
  };
}

/** Every column but the key, each taking the value of the row that was refused. */
const AIRPORT_OVERWRITE = Object.fromEntries(
  Object.entries(getTableColumns(airports))
    .filter(([, column]) => !column.primary)
    .map(([field, column]) => [field, sql.raw(`excluded."${column.name}"`)])
);

/**
 * Applies a fresh parse of Custom Scenery to the cache without reading Global
 * Airports. The `airports` table holds the merged set (a full scan writes each
 * pack's airport over the global one, and single-airport reads use only that
 * table), so the pack airports are written to both tables.
 *
 * Returns false, with nothing changed, when an airport that came from a pack
 * is no longer in any pack: what it had replaced is only in the global file,
 * so that case needs a full scan.
 */
export async function applyCustomAirports(airportEntries: ParsedAirportEntry[]): Promise<boolean> {
  const db = getDb();
  const next = new Set(airportEntries.map((a) => a.icao));
  const previous = db.select({ icao: airportsCustom.icao }).from(airportsCustom).all();
  if (previous.some((row) => !next.has(row.icao))) return false;

  clearCustomAirports();
  await insertCustomAirports(airportEntries);

  const rows = airportEntries.map(toAirportRow);
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    db.insert(airports)
      .values(rows.slice(i, i + CHUNK_SIZE))
      .onConflictDoUpdate({ target: airports.icao, set: AIRPORT_OVERWRITE })
      .run();
  }
  forgetAirportCodes();
  return true;
}

/**
 * Stores the Custom Scenery files after `applyCustomAirports`, keeping the
 * row of the global file (its airports were not read again, so its stored
 * time must stay) and the scanner version.
 */
export function replaceCustomFileMeta(
  globalPath: string,
  customFiles: AptFileInfo[],
  airportCounts: Map<string, number>
): void {
  const db = getDb();
  db.delete(aptFileMeta)
    .where(notInArray(aptFileMeta.path, [globalPath, SCANNER_META_PATH]))
    .run();

  // A full scan stores the merged total against the global file; the progress
  // bar's estimate is the sum of these counts.
  db.update(aptFileMeta)
    .set({ airportCount: getAirportCount() })
    .where(eq(aptFileMeta.path, globalPath))
    .run();

  const byPath = new Map<string, AptFileInfo>();
  for (const f of customFiles) if (f.path !== globalPath) byPath.set(f.path, f);
  if (byPath.size === 0) return;
  db.insert(aptFileMeta)
    .values(
      [...byPath.values()].map((f) => ({
        path: f.path,
        mtime: f.mtime,
        airportCount: airportCounts.get(f.path) ?? 0,
      }))
    )
    .run();
}

/**
 * Whether the only files that changed are Custom Scenery packs, with the
 * global file as it was when its airports were stored.
 */
export function isCustomOnlyChange(changes: CacheCheckResult, globalPath: string | null): boolean {
  if (!changes.needsReload || changes.scannerChanged || globalPath === null) return false;
  if (!getStoredFileMeta().has(globalPath)) return false;
  return ![...changes.changedFiles, ...changes.newFiles, ...changes.deletedFiles].includes(
    globalPath
  );
}

/**
 * Batch insert airports into database
 */
export async function insertAirports(airportEntries: ParsedAirportEntry[]): Promise<void> {
  const db = getDb();
  forgetAirportCodes();

  const airportArray = airportEntries.map((a) => ({
    icao: a.icao,
    name: a.name,
    lat: a.lat,
    lon: a.lon,
    type: a.type,
    elevation: a.elevation,
    runwayCount: a.runwayCount,
    primarySurfaceType: a.primarySurfaceType,
    maxStandCode: a.maxStandCode,
    data: a.data,
    sourceFile: a.sourceFile,
    city: a.city,
    country: a.country,
    iataCode: a.iataCode,
    faaCode: a.faaCode,
    icaoCode: a.icaoCode,
    localCode: a.localCode,
    regionCode: a.regionCode,
    state: a.state,
    transitionAlt: a.transitionAlt,
    transitionLevel: a.transitionLevel,
    towerServiceType: a.towerServiceType,
    driveOnLeft: a.driveOnLeft,
    guiLabel: a.guiLabel,
  }));

  // Batch insert in chunks of 500, yielding between them so the main
  // process stays responsive during a bulk load.
  const CHUNK_SIZE = 500;
  for (let i = 0; i < airportArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = airportArray.slice(i, i + CHUNK_SIZE);
    db.insert(airports).values(chunk).run();
  }
  forgetAirportCodes();
}

/**
 * Batch insert custom scenery airports into the custom table
 */
export async function insertCustomAirports(airportEntries: ParsedAirportEntry[]): Promise<void> {
  const db = getDb();

  const airportArray = airportEntries.map((a) => ({
    icao: a.icao,
    name: a.name,
    lat: a.lat,
    lon: a.lon,
    type: a.type,
    elevation: a.elevation,
    runwayCount: a.runwayCount,
    primarySurfaceType: a.primarySurfaceType,
    maxStandCode: a.maxStandCode,
    data: a.data,
    sourceFile: a.sourceFile,
    city: a.city,
    country: a.country,
    iataCode: a.iataCode,
    faaCode: a.faaCode,
    icaoCode: a.icaoCode,
    localCode: a.localCode,
    regionCode: a.regionCode,
    state: a.state,
    transitionAlt: a.transitionAlt,
    transitionLevel: a.transitionLevel,
    towerServiceType: a.towerServiceType,
    driveOnLeft: a.driveOnLeft,
    guiLabel: a.guiLabel,
  }));

  const CHUNK_SIZE = 500;
  for (let i = 0; i < airportArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = airportArray.slice(i, i + CHUNK_SIZE);
    db.insert(airportsCustom).values(chunk).run();
  }
}

/**
 * Get all airports from database
 */
const FILTER_BY_KIND: Partial<Record<SurfaceKind, Airport['surfaceType']>> = {
  asphalt: 'paved',
  concrete: 'paved',
  grass: 'unpaved',
  dirt: 'unpaved',
  gravel: 'unpaved',
  lakebed: 'unpaved',
  water: 'water',
};

/** The map filter's surface group for an apt.dat surface code. */
function deriveSurfaceType(code: number | null): Airport['surfaceType'] {
  const kind = code === null ? null : surfaceKind(code);
  return (kind && FILTER_BY_KIND[kind]) ?? 'other';
}

const NO_CIFP: ReadonlySet<string> = new Set();

export function getAllAirportsFromDb(procedureIcaos: ReadonlySet<string> = NO_CIFP): Airport[] {
  const db = getDb();

  const selectFields = {
    icao: airports.icao,
    iataCode: airports.iataCode,
    name: airports.name,
    lat: airports.lat,
    lon: airports.lon,
    type: airports.type,
    elevation: airports.elevation,
    sourceFile: airports.sourceFile,
    runwayCount: airports.runwayCount,
    primarySurfaceType: airports.primarySurfaceType,
    maxStandCode: airports.maxStandCode,
    country: airports.country,
  };

  // Load global airports into a map
  const globalResults = db.select(selectFields).from(airports).all();
  const merged = new Map<string, (typeof globalResults)[0] & { isCustom: boolean }>();

  for (const r of globalResults) {
    merged.set(r.icao, { ...r, isCustom: false });
  }

  // Load custom airports — override global on same ICAO
  const customResults = db
    .select({
      icao: airportsCustom.icao,
      iataCode: airportsCustom.iataCode,
      name: airportsCustom.name,
      lat: airportsCustom.lat,
      lon: airportsCustom.lon,
      type: airportsCustom.type,
      elevation: airportsCustom.elevation,
      sourceFile: airportsCustom.sourceFile,
      runwayCount: airportsCustom.runwayCount,
      primarySurfaceType: airportsCustom.primarySurfaceType,
      maxStandCode: airportsCustom.maxStandCode,
      country: airportsCustom.country,
    })
    .from(airportsCustom)
    .all();

  for (const r of customResults) {
    merged.set(r.icao, { ...r, isCustom: true });
  }

  const codes = airportCodes();
  return Array.from(merged.values()).map((r) => ({
    icao: codes.shown(r.icao),
    aptId: codes.shown(r.icao) === r.icao ? undefined : r.icao,
    iataCode: r.iataCode ?? undefined,
    name: r.name,
    lat: r.lat,
    lon: r.lon,
    type: r.type as Airport['type'],
    isCustom: r.isCustom,
    runwayCount: r.runwayCount ?? 0,
    surfaceType: deriveSurfaceType(r.primarySurfaceType ?? null),
    elevation: r.elevation ?? 0,
    country: r.country ?? '',
    hasProcedures: codes.forms(r.icao).some((id) => procedureIcaos.has(id)),
    maxStandCode: r.maxStandCode ?? undefined,
  }));
}

/**
 * Get distinct country names from the airports table
 */
export function getDistinctCountries(): string[] {
  const db = getDb();
  const results = db.selectDistinct({ country: airports.country }).from(airports).all();

  return results
    .map((r) => r.country ?? 'N/A')
    .filter((c) => c.length > 0)
    .sort();
}

/**
 * Get airport count from database
 */
export function getAirportCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(airports).get();
  return result?.count || 0;
}

/**
 * Get airports inside a lat/lon bounding box, custom scenery overriding
 * global on the same ICAO. Callers that need "airports near a point" use
 * this instead of loading the whole airports table into memory.
 */
export function getAirportsInBounds(
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number
): Array<{ icao: string; name: string; lat: number; lon: number }> {
  const db = getDb();

  const globalResults = db
    .select({ icao: airports.icao, name: airports.name, lat: airports.lat, lon: airports.lon })
    .from(airports)
    .where(
      and(
        gte(airports.lat, minLat),
        lte(airports.lat, maxLat),
        gte(airports.lon, minLon),
        lte(airports.lon, maxLon)
      )
    )
    .all();

  const customResults = db
    .select({
      icao: airportsCustom.icao,
      name: airportsCustom.name,
      lat: airportsCustom.lat,
      lon: airportsCustom.lon,
    })
    .from(airportsCustom)
    .where(
      and(
        gte(airportsCustom.lat, minLat),
        lte(airportsCustom.lat, maxLat),
        gte(airportsCustom.lon, minLon),
        lte(airportsCustom.lon, maxLon)
      )
    )
    .all();

  const merged = new Map(globalResults.map((r) => [r.icao, r]));
  for (const r of customResults) {
    merged.set(r.icao, r);
  }
  const codes = airportCodes();
  return [...merged.values()].map((r) => ({ ...r, icao: codes.shown(r.icao) }));
}

/** Elevation (ft) and country of an airport; custom scenery wins over the global set. */
export function getAirportFacts(
  icao: string
): { elevationFt: Feet | null; country: string | null } | null {
  const db = getDb();
  const code = airportCodes().header(icao);
  const custom = db
    .select({ elevation: airportsCustom.elevation, country: airportsCustom.country })
    .from(airportsCustom)
    .where(eq(airportsCustom.icao, code))
    .get();
  const row =
    custom ??
    db
      .select({ elevation: airports.elevation, country: airports.country })
      .from(airports)
      .where(eq(airports.icao, code))
      .get();
  if (row) return { elevationFt: row.elevation, country: row.country || null };
  return null;
}

/** The airport's name as the map shows it; custom scenery wins over the global set. */
export function getAirportName(icao: string): string | null {
  const db = getDb();
  const code = airportCodes().header(icao);
  const custom = db
    .select({ name: airportsCustom.name })
    .from(airportsCustom)
    .where(eq(airportsCustom.icao, code))
    .get();
  if (custom?.name) return custom.name;
  const global = db
    .select({ name: airports.name })
    .from(airports)
    .where(eq(airports.icao, code))
    .get();
  return global?.name || null;
}

/**
 * The scenery pack folder an apt.dat belongs to: the folder that holds its
 * `Earth nav data`. Works for either path separator, whatever machine wrote it.
 */
export function sceneryPackOf(sourceFile: string | null | undefined): string | null {
  const parts = (sourceFile ?? '').split(/[\\/]+/).filter(Boolean);
  return parts.length >= 3 ? (parts[parts.length - 3] ?? null) : null;
}

/**
 * Whether the app reads an airport from Custom Scenery or from X-Plane's own
 * airports, and from which pack. Custom wins, as it does on the map. Note the
 * app takes the last pack holding the airport; X-Plane may load another.
 */
export function getAirportScenery(icao: string | null | undefined): AirportScenery {
  if (!icao) return { source: 'unknown', pack: null };
  try {
    const db = getDb();
    const code = airportCodes().header(icao);
    const custom = db
      .select({ sourceFile: airportsCustom.sourceFile })
      .from(airportsCustom)
      .where(eq(airportsCustom.icao, code))
      .get();
    if (custom) return { source: 'custom', pack: sceneryPackOf(custom.sourceFile) };
    const global = db
      .select({ sourceFile: airports.sourceFile })
      .from(airports)
      .where(eq(airports.icao, code))
      .get();
    if (global) return { source: 'default', pack: sceneryPackOf(global.sourceFile) };
  } catch (err) {
    logger.data.warn(`Could not look up the scenery source of ${icao}`, err);
  }
  return { source: 'unknown', pack: null };
}

/**
 * Get custom scenery airport count from database
 */
export function getCustomAirportCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(airportsCustom).get();
  return result?.count || 0;
}

// ============================================================================
// Source Breakdown Operations
// ============================================================================

/**
 * Compute airport breakdown from database (used when cache is valid)
 */
export function getAirportBreakdown(): AirportSourceBreakdown {
  const db = getDb();

  // Count total airports
  const totalResult = db.select({ count: count() }).from(airports).get();
  const total = totalResult?.count || 0;

  // Count custom scenery airports (sourceFile contains 'Custom Scenery')
  const customResult = db
    .select({ count: count() })
    .from(airports)
    .where(like(airports.sourceFile, '%Custom Scenery%'))
    .get();
  const customCount = customResult?.count || 0;

  // Count custom scenery packs from aptFileMeta
  const customPacks = db
    .select()
    .from(aptFileMeta)
    .where(like(aptFileMeta.path, '%Custom Scenery%'))
    .all();

  const breakdown = {
    globalAirports: total - customCount,
    customScenery: customCount,
    customSceneryPacks: customPacks.length,
  };

  logger.data.info(
    `Airport breakdown from cache: ${breakdown.globalAirports} Global, ${customCount} Custom (${customPacks.length} packs)`
  );

  return breakdown;
}
