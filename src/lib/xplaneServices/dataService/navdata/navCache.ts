/**
 * Navigation Data Cache
 * SQLite caching for parsed navigation data (navaids, waypoints, airways, airspaces).
 * Tracks file modification times to invalidate cache when data files change.
 */
import { type AnyColumn, type SQL, count, eq, sql } from 'drizzle-orm';
import { airspaces, airways, getDb, navFileMeta, navaids, waypoints } from '@/lib/db';
import { getFileMtime } from '@/lib/utils/fsEntries';
import { boundsAroundPoint } from '@/lib/utils/geomath';
import logger from '@/lib/utils/logger';
import { signedAngleDelta } from '@/lib/utils/math';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type { Coordinates } from '@/types/geo';
import type {
  Airspace,
  AirspaceClass,
  AirwayDirection,
  AirwaySegment,
  CoordResolver,
  FixTypeCode,
  Navaid,
  Waypoint,
} from '@/types/navigation';
import { FixTypeNumber } from '@/types/navigation';
import type { NauticalMiles } from '@/types/units';

// ============================================================================
// Types
// ============================================================================

export type NavDataType =
  | 'navaids'
  | 'waypoints'
  | 'airways'
  | 'airspaces'
  // Optional pilot-created files merged into navaids / waypoints. They get their own meta
  // rows so a change to user_nav.dat / user_fix.dat invalidates the merged cache.
  | 'user-navaids'
  | 'user-waypoints';

/**
 * Bump a type's version whenever its parser changes what it stores, so caches built by the
 * old parser are read again from the source file. The file's mtime alone cannot tell.
 * airways 2: the one-way letter and the level family were read from each other's field.
 * airways 3: segments topping above FL600 were dropped by the level bound.
 * navaids 2: row-12 paired DME components are no longer stored (duplicate symbols).
 * navaids 3: ILS variation is the difference between true bearing and magnetic course, and
 *   the course is stored; it used to hold the course itself.
 */
export const PARSER_VERSIONS: Record<NavDataType, number> = {
  navaids: 3,
  waypoints: 1,
  airways: 3,
  airspaces: 1,
  'user-navaids': 1,
  'user-waypoints': 1,
};
export type NavSourceType = 'navigraph' | 'xplane-default' | 'unknown';

export interface NavFileInfo {
  path: string;
  mtime: number;
  dataType: NavDataType;
  sourceType: NavSourceType;
}

export interface NavCacheCheckResult {
  needsReload: boolean;
  reason?: string;
}

/**
 * Detect source type from file path
 * Custom Data/ = Navigraph, Resources/default data/ = X-Plane default
 */
export function detectSourceType(filePath: string): NavSourceType {
  if (filePath.includes('Custom Data')) {
    return 'navigraph';
  }
  if (filePath.includes('Resources') && filePath.includes('default data')) {
    return 'xplane-default';
  }
  return 'unknown';
}

// ============================================================================
// File Metadata Operations
// ============================================================================

/**
 * Get stored file metadata for a specific data type
 */
export function getStoredNavFileMeta(
  dataType: NavDataType
): { path: string; mtime: number; sourceType: NavSourceType; parserVersion: number } | null {
  const db = getDb();
  const stored = db.select().from(navFileMeta).where(eq(navFileMeta.dataType, dataType)).get();

  return stored
    ? {
        path: stored.path,
        mtime: stored.mtime,
        sourceType: (stored.sourceType as NavSourceType) || 'unknown',
        parserVersion: stored.parserVersion ?? 0,
      }
    : null;
}

/**
 * Check if cache needs to be reloaded for a specific data type
 * Validates: path, mtime, and source type (Navigraph vs X-Plane)
 */
export function checkNavCacheValidity(
  currentPath: string,
  dataType: NavDataType
): NavCacheCheckResult {
  const stored = getStoredNavFileMeta(dataType);

  if (!stored) {
    return { needsReload: true, reason: 'No cached data' };
  }

  if (stored.parserVersion !== PARSER_VERSIONS[dataType]) {
    return { needsReload: true, reason: 'Parser updated' };
  }

  // Check if source changed (Navigraph ↔ X-Plane)
  const currentSource = detectSourceType(currentPath);
  if (stored.sourceType !== currentSource) {
    return {
      needsReload: true,
      reason: `Source changed: ${stored.sourceType} → ${currentSource}`,
    };
  }

  // Check if path changed (handles file location changes within same source)
  if (stored.path !== currentPath) {
    return { needsReload: true, reason: 'File path changed' };
  }

  // Check if file exists
  const currentMtime = getFileMtime(currentPath);
  if (currentMtime === null) {
    return { needsReload: true, reason: 'File not found' };
  }

  // Check if file was modified
  if (stored.mtime !== currentMtime) {
    return { needsReload: true, reason: 'File modified' };
  }

  return { needsReload: false };
}

/**
 * Cache validity of an optional pilot file (user_nav.dat / user_fix.dat) merged into a
 * main data type. Unlike `checkNavCacheValidity`, a missing file is a valid state — the
 * cache only goes stale when the file appears, disappears, moves or changes.
 */
export function checkUserNavFileValidity(
  currentPath: string,
  dataType: NavDataType
): NavCacheCheckResult {
  const stored = getStoredNavFileMeta(dataType);
  const currentMtime = getFileMtime(currentPath);

  if (!stored) {
    return currentMtime === null
      ? { needsReload: false }
      : { needsReload: true, reason: `${dataType} file added` };
  }
  if (currentMtime === null) {
    return { needsReload: true, reason: `${dataType} file removed` };
  }
  if (stored.path !== currentPath) {
    return { needsReload: true, reason: `${dataType} file path changed` };
  }
  if (stored.mtime !== currentMtime) {
    return { needsReload: true, reason: `${dataType} file modified` };
  }
  return { needsReload: false };
}

/**
 * Update stored file metadata after successful load
 */
export function updateNavFileMeta(
  filePath: string,
  dataType: NavDataType,
  recordCount: number
): void {
  const db = getDb();
  const mtime = getFileMtime(filePath);
  if (mtime === null) return;

  const sourceType = detectSourceType(filePath);

  // Delete existing entry for this data type
  db.delete(navFileMeta).where(eq(navFileMeta.dataType, dataType)).run();

  // Insert new entry with source type
  db.insert(navFileMeta)
    .values({
      path: filePath,
      mtime,
      recordCount,
      dataType,
      sourceType,
      parserVersion: PARSER_VERSIONS[dataType],
    })
    .run();

  logger.data.debug(
    `Updated ${dataType} cache: ${recordCount} records from ${sourceType} (${filePath})`
  );
}

/**
 * Record an optional pilot file's state after a load. A missing file clears its meta row,
 * so `checkUserNavFileValidity` treats "still missing" as valid and "removed" as stale.
 */
export function updateUserNavFileMeta(
  filePath: string,
  dataType: NavDataType,
  recordCount: number
): void {
  if (getFileMtime(filePath) === null) {
    const db = getDb();
    db.delete(navFileMeta).where(eq(navFileMeta.dataType, dataType)).run();
    return;
  }
  updateNavFileMeta(filePath, dataType, recordCount);
}

// ============================================================================
// Navaids Database Operations
// ============================================================================

/**
 * Clear all navaids from database
 */
export function clearNavaids(): void {
  const db = getDb();
  db.delete(navaids).run();
}

/**
 * Batch insert navaids into database
 */
export async function insertNavaids(navaidList: Navaid[]): Promise<void> {
  const db = getDb();

  const navaidArray = navaidList.map((n) => ({
    navaidId: n.id,
    name: n.name,
    type: n.type,
    lat: n.latitude,
    lon: n.longitude,
    elevation: n.elevation,
    frequency: n.frequency,
    range: n.range,
    magneticVariation: n.magneticVariation,
    region: n.region,
    country: n.country,
    bearing: n.bearing,
    associatedAirport: n.associatedAirport,
    associatedRunway: n.associatedRunway,
    glidepathAngle: n.glidepathAngle,
    course: n.course,
    lengthOffset: n.lengthOffset,
    thresholdCrossingHeight: n.thresholdCrossingHeight,
    refPathIdentifier: n.refPathIdentifier,
    approachPerformance: n.approachPerformance,
  }));

  // Batch insert in chunks, yielding between them so the main process
  // stays responsive during a bulk load.
  const CHUNK_SIZE = 1000;
  for (let i = 0; i < navaidArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = navaidArray.slice(i, i + CHUNK_SIZE);
    db.insert(navaids).values(chunk).run();
  }
}

/**
 * Get all navaids from database
 */
export function getAllNavaidsFromDb(): Navaid[] {
  const db = getDb();
  const results = db.select().from(navaids).all();

  return results.map((r) => ({
    id: r.navaidId,
    name: r.name,
    type: r.type as Navaid['type'],
    latitude: r.lat,
    longitude: r.lon,
    elevation: r.elevation ?? 0,
    frequency: r.frequency ?? 0,
    range: r.range ?? 0,
    magneticVariation: r.magneticVariation ?? 0,
    region: r.region ?? '',
    country: r.country ?? '',
    bearing: r.bearing ?? undefined,
    associatedAirport: r.associatedAirport ?? undefined,
    associatedRunway: r.associatedRunway ?? undefined,
    glidepathAngle: r.glidepathAngle ?? undefined,
    course: r.course ?? undefined,
    lengthOffset: r.lengthOffset ?? undefined,
    thresholdCrossingHeight: r.thresholdCrossingHeight ?? undefined,
    refPathIdentifier: r.refPathIdentifier ?? undefined,
    approachPerformance: r.approachPerformance as Navaid['approachPerformance'],
  }));
}

/**
 * Get navaid count from database
 */
export function getNavaidCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(navaids).get();
  return result?.count ?? 0;
}

// ============================================================================
// Navaid Query Functions (Efficient SQLite Queries)
// ============================================================================

/**
 * Get a navaid by ID and region (exact match)
 * Uses composite index for fast lookup
 */
export function getNavaidByIdRegion(
  navaidId: string,
  region: string
): { id: string; latitude: number; longitude: number; type: string; region: string } | null {
  const db = getDb();
  const result = db
    .select({
      navaidId: navaids.navaidId,
      lat: navaids.lat,
      lon: navaids.lon,
      type: navaids.type,
      region: navaids.region,
    })
    .from(navaids)
    .where(
      sql`${navaids.navaidId} = ${navaidId.toUpperCase()} AND ${navaids.region} = ${region.toUpperCase()}`
    )
    .get();

  return result
    ? {
        id: result.navaidId,
        latitude: result.lat,
        longitude: result.lon,
        type: result.type,
        region: result.region ?? '',
      }
    : null;
}

/**
 * Get the nearest navaid by ID within a max distance from a point
 * Used as fallback when region doesn't match
 */
export function getNavaidNearestById(
  navaidId: string,
  lat: number,
  lon: number,
  maxDistNm: NauticalMiles
): { id: string; latitude: number; longitude: number; type: string; region: string } | null {
  const db = getDb();

  const { minLat, maxLat, lonBuffer } = searchBox(lat, maxDistNm);
  const minLon = lon - lonBuffer;
  const maxLon = lon + lonBuffer;

  const results = db
    .select({
      navaidId: navaids.navaidId,
      lat: navaids.lat,
      lon: navaids.lon,
      type: navaids.type,
      region: navaids.region,
    })
    .from(navaids)
    .where(
      sql`${navaids.navaidId} = ${navaidId.toUpperCase()}
          AND ${navaids.lat} BETWEEN ${minLat} AND ${maxLat}
          AND ${navaids.lon} BETWEEN ${minLon} AND ${maxLon}`
    )
    .all();

  if (results.length === 0) return null;

  const nearest = nearestWithin(results, lat, lon, maxDistNm);
  if (!nearest) return null;

  return {
    id: nearest.navaidId,
    latitude: nearest.lat,
    longitude: nearest.lon,
    type: nearest.type,
    region: nearest.region ?? '',
  };
}

/**
 * The latitude band and longitude half-width, in degrees, of a box that contains a circle
 * of `maxDistNm` around a latitude. A degree is about 60 NM; a degree of longitude shrinks
 * with latitude, and near a pole it is tiny, so there the box widens to the whole circle.
 */
function searchBox(
  lat: number,
  maxDistNm: NauticalMiles
): { minLat: number; maxLat: number; lonBuffer: number } {
  const degBuffer = maxDistNm / 60;
  const lonBuffer = Math.min(180, degBuffer / Math.max(1e-6, Math.cos((lat * Math.PI) / 180)));
  return { minLat: lat - degBuffer, maxLat: lat + degBuffer, lonBuffer };
}

/**
 * The row closest to a point, or null when none is within `maxDistNm`. Distance is the
 * flat approximation (a degree is 60 NM, longitude scaled by the cosine of the latitude),
 * which is enough to choose between same-named fixes and far cheaper than a great circle.
 */
function nearestWithin<T extends { lat: number; lon: number }>(
  rows: T[],
  lat: number,
  lon: number,
  maxDistNm: NauticalMiles
): T | null {
  let nearest = rows[0];
  let nearestDist = Infinity;

  for (const r of rows) {
    const dLat = (r.lat - lat) * 60;
    const dLon = signedAngleDelta(lon, r.lon) * 60 * Math.cos((lat * Math.PI) / 180);
    const dist = Math.sqrt(dLat * dLat + dLon * dLon);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = r;
    }
  }

  if (!nearest || nearestDist > maxDistNm) return null;
  return nearest;
}

/**
 * The longitude spans of a box `lonBuffer` degrees either side of `lon`, split in two where
 * it crosses the antimeridian, so a fix just past 180 is still inside the box.
 */
export function lonSpans(lon: number, lonBuffer: number): [number, number][] {
  if (lonBuffer >= 180) return [[-180, 180]];
  const min = lon - lonBuffer;
  const max = lon + lonBuffer;
  if (min < -180) {
    return [
      [min + 360, 180],
      [-180, max],
    ];
  }
  if (max > 180) {
    return [
      [min, 180],
      [-180, max - 360],
    ];
  }
  return [[min, max]];
}

function lonSpansSql(column: AnyColumn, spans: [number, number][]): SQL {
  const parts = spans.map(([min, max]) => sql`${column} BETWEEN ${min} AND ${max}`);
  return parts.length === 1 ? parts[0]! : sql`(${sql.join(parts, sql` OR `)})`;
}

/**
 * Get the nearest navaid by ID with full enriched data (name, frequency)
 * Used for flight plan waypoint enrichment
 */
export function getNavaidEnrichedById(
  navaidId: string,
  lat: number,
  lon: number,
  maxDistNm: NauticalMiles
): {
  id: string;
  name: string;
  type: string;
  frequency: number;
  region: string;
  latitude: number;
  longitude: number;
} | null {
  const db = getDb();

  const { minLat, maxLat, lonBuffer } = searchBox(lat, maxDistNm);

  const results = db
    .select({
      navaidId: navaids.navaidId,
      name: navaids.name,
      lat: navaids.lat,
      lon: navaids.lon,
      type: navaids.type,
      frequency: navaids.frequency,
      region: navaids.region,
    })
    .from(navaids)
    .where(
      sql`${navaids.navaidId} = ${navaidId.toUpperCase()}
          AND ${navaids.lat} BETWEEN ${minLat} AND ${maxLat}
          AND ${lonSpansSql(navaids.lon, lonSpans(lon, lonBuffer))}`
    )
    .all();

  if (results.length === 0) return null;

  const nearest = nearestWithin(results, lat, lon, maxDistNm);
  if (!nearest) return null;

  return {
    id: nearest.navaidId,
    name: nearest.name,
    type: nearest.type,
    frequency: nearest.frequency ?? 0,
    region: nearest.region ?? '',
    latitude: nearest.lat,
    longitude: nearest.lon,
  };
}

/**
 * Get navaids within geographic bounds (for viewport display)
 * Optionally filter by type (VOR, NDB, DME, etc.)
 */
export function getNavaidsInBounds(
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  types?: string[],
  limit: number = 5000
): Navaid[] {
  const db = getDb();

  const query = db
    .select()
    .from(navaids)
    .where(
      types && types.length > 0
        ? sql`${navaids.lat} BETWEEN ${minLat} AND ${maxLat}
              AND ${navaids.lon} BETWEEN ${minLon} AND ${maxLon}
              AND ${navaids.type} IN (${sql.join(
                types.map((t) => sql`${t}`),
                sql`, `
              )})`
        : sql`${navaids.lat} BETWEEN ${minLat} AND ${maxLat}
              AND ${navaids.lon} BETWEEN ${minLon} AND ${maxLon}`
    )
    .limit(limit);

  const results = query.all();

  return results.map((r) => ({
    id: r.navaidId,
    name: r.name,
    type: r.type as Navaid['type'],
    latitude: r.lat,
    longitude: r.lon,
    elevation: r.elevation ?? 0,
    frequency: r.frequency ?? 0,
    range: r.range ?? 0,
    magneticVariation: r.magneticVariation ?? 0,
    region: r.region ?? '',
    country: r.country ?? '',
    bearing: r.bearing ?? undefined,
    associatedAirport: r.associatedAirport ?? undefined,
    associatedRunway: r.associatedRunway ?? undefined,
    glidepathAngle: r.glidepathAngle ?? undefined,
    course: r.course ?? undefined,
    lengthOffset: r.lengthOffset ?? undefined,
    thresholdCrossingHeight: r.thresholdCrossingHeight ?? undefined,
    refPathIdentifier: r.refPathIdentifier ?? undefined,
    approachPerformance: r.approachPerformance as Navaid['approachPerformance'],
  }));
}

/**
 * Get approach navaids by associated airport (ILS, LOC, GS, markers, etc.)
 */
export function getNavaidsByAirport(airportIcao: string): Navaid[] {
  const db = getDb();
  const results = db
    .select()
    .from(navaids)
    .where(sql`${navaids.associatedAirport} = ${airportIcao.toUpperCase()}`)
    .all();

  return results.map((r) => ({
    id: r.navaidId,
    name: r.name,
    type: r.type as Navaid['type'],
    latitude: r.lat,
    longitude: r.lon,
    elevation: r.elevation ?? 0,
    frequency: r.frequency ?? 0,
    range: r.range ?? 0,
    magneticVariation: r.magneticVariation ?? 0,
    region: r.region ?? '',
    country: r.country ?? '',
    bearing: r.bearing ?? undefined,
    associatedAirport: r.associatedAirport ?? undefined,
    associatedRunway: r.associatedRunway ?? undefined,
    glidepathAngle: r.glidepathAngle ?? undefined,
    course: r.course ?? undefined,
    lengthOffset: r.lengthOffset ?? undefined,
    thresholdCrossingHeight: r.thresholdCrossingHeight ?? undefined,
    refPathIdentifier: r.refPathIdentifier ?? undefined,
    approachPerformance: r.approachPerformance as Navaid['approachPerformance'],
  }));
}

/**
 * Get approach navaids by associated airport and runway
 */
export function getNavaidsByAirportRunway(airportIcao: string, runway: string): Navaid[] {
  const db = getDb();
  const results = db
    .select()
    .from(navaids)
    .where(
      sql`${navaids.associatedAirport} = ${airportIcao.toUpperCase()}
          AND ${navaids.associatedRunway} = ${runway.toUpperCase()}`
    )
    .all();

  return results.map((r) => ({
    id: r.navaidId,
    name: r.name,
    type: r.type as Navaid['type'],
    latitude: r.lat,
    longitude: r.lon,
    elevation: r.elevation ?? 0,
    frequency: r.frequency ?? 0,
    range: r.range ?? 0,
    magneticVariation: r.magneticVariation ?? 0,
    region: r.region ?? '',
    country: r.country ?? '',
    bearing: r.bearing ?? undefined,
    associatedAirport: r.associatedAirport ?? undefined,
    associatedRunway: r.associatedRunway ?? undefined,
    glidepathAngle: r.glidepathAngle ?? undefined,
    course: r.course ?? undefined,
    lengthOffset: r.lengthOffset ?? undefined,
    thresholdCrossingHeight: r.thresholdCrossingHeight ?? undefined,
    refPathIdentifier: r.refPathIdentifier ?? undefined,
    approachPerformance: r.approachPerformance as Navaid['approachPerformance'],
  }));
}

/**
 * Search navaids by ID or name (with limit)
 */
export function searchNavaidsDb(query: string, limit: number = 20): Navaid[] {
  const db = getDb();
  const upperQuery = `%${query.toUpperCase()}%`;
  const results = db
    .select()
    .from(navaids)
    .where(sql`${navaids.navaidId} LIKE ${upperQuery} OR ${navaids.name} LIKE ${upperQuery}`)
    .limit(limit)
    .all();

  return results.map((r) => ({
    id: r.navaidId,
    name: r.name,
    type: r.type as Navaid['type'],
    latitude: r.lat,
    longitude: r.lon,
    elevation: r.elevation ?? 0,
    frequency: r.frequency ?? 0,
    range: r.range ?? 0,
    magneticVariation: r.magneticVariation ?? 0,
    region: r.region ?? '',
    country: r.country ?? '',
    bearing: r.bearing ?? undefined,
    associatedAirport: r.associatedAirport ?? undefined,
    associatedRunway: r.associatedRunway ?? undefined,
    glidepathAngle: r.glidepathAngle ?? undefined,
    course: r.course ?? undefined,
    lengthOffset: r.lengthOffset ?? undefined,
    thresholdCrossingHeight: r.thresholdCrossingHeight ?? undefined,
    refPathIdentifier: r.refPathIdentifier ?? undefined,
    approachPerformance: r.approachPerformance as Navaid['approachPerformance'],
  }));
}

/**
 * Search waypoints by ID (with limit)
 */
export function searchWaypointsDb(query: string, limit: number = 20): Waypoint[] {
  const db = getDb();
  const upperQuery = `%${query.toUpperCase()}%`;
  const results = db
    .select()
    .from(waypoints)
    .where(sql`${waypoints.waypointId} LIKE ${upperQuery}`)
    .limit(limit)
    .all();

  return results.map((r) => ({
    id: r.waypointId,
    latitude: r.lat,
    longitude: r.lon,
    region: r.region,
    areaCode: r.areaCode,
    description: r.description ?? '',
  }));
}

/**
 * Get navaid counts grouped by type
 */
export function getNavaidCountsByType(): Record<string, number> {
  const db = getDb();
  const results = db
    .select({ type: navaids.type, count: count() })
    .from(navaids)
    .groupBy(navaids.type)
    .all();

  const counts: Record<string, number> = {};
  for (const r of results) {
    counts[r.type] = r.count;
  }
  return counts;
}

// ============================================================================
// Waypoints Database Operations
// ============================================================================

/**
 * Clear all waypoints from database
 */
export function clearWaypoints(): void {
  const db = getDb();
  db.delete(waypoints).run();
}

/**
 * Batch insert waypoints into database
 */
export async function insertWaypoints(waypointList: Waypoint[]): Promise<void> {
  const db = getDb();

  const waypointArray = waypointList.map((w) => ({
    waypointId: w.id,
    lat: w.latitude,
    lon: w.longitude,
    region: w.region,
    areaCode: w.areaCode,
    description: w.description,
  }));

  // Batch insert in chunks, yielding between them so the main process
  // stays responsive during a bulk load.
  const CHUNK_SIZE = 1000;
  for (let i = 0; i < waypointArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = waypointArray.slice(i, i + CHUNK_SIZE);
    db.insert(waypoints).values(chunk).run();
  }
}

/**
 * Get all waypoints from database
 */
export function getAllWaypointsFromDb(): Waypoint[] {
  const db = getDb();
  const results = db.select().from(waypoints).all();

  return results.map((r) => ({
    id: r.waypointId,
    latitude: r.lat,
    longitude: r.lon,
    region: r.region,
    areaCode: r.areaCode,
    description: r.description ?? '',
  }));
}

/**
 * Get waypoint count from database
 */
export function getWaypointCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(waypoints).get();
  return result?.count ?? 0;
}

// ============================================================================
// Waypoint Query Functions (Efficient SQLite Queries)
// ============================================================================

/**
 * Get a waypoint by ID and region (exact match)
 * Uses composite index for fast lookup
 */
export function getWaypointByIdRegion(
  waypointId: string,
  region: string
): { id: string; latitude: number; longitude: number; region: string } | null {
  const db = getDb();
  const result = db
    .select({
      waypointId: waypoints.waypointId,
      lat: waypoints.lat,
      lon: waypoints.lon,
      region: waypoints.region,
    })
    .from(waypoints)
    .where(
      sql`${waypoints.waypointId} = ${waypointId.toUpperCase()} AND ${waypoints.region} = ${region.toUpperCase()}`
    )
    .get();

  return result
    ? { id: result.waypointId, latitude: result.lat, longitude: result.lon, region: result.region }
    : null;
}

/**
 * Get the nearest waypoint by ID within a max distance from a point
 * Used as fallback when region doesn't match
 */
export function getWaypointNearestById(
  waypointId: string,
  lat: number,
  lon: number,
  maxDistNm: NauticalMiles
): { id: string; latitude: number; longitude: number; region: string; description: string } | null {
  const db = getDb();

  const { minLat, maxLat, lonBuffer } = searchBox(lat, maxDistNm);

  const results = db
    .select({
      waypointId: waypoints.waypointId,
      lat: waypoints.lat,
      lon: waypoints.lon,
      region: waypoints.region,
      description: waypoints.description,
    })
    .from(waypoints)
    .where(
      sql`${waypoints.waypointId} = ${waypointId.toUpperCase()}
          AND ${waypoints.lat} BETWEEN ${minLat} AND ${maxLat}
          AND ${lonSpansSql(waypoints.lon, lonSpans(lon, lonBuffer))}`
    )
    .all();

  if (results.length === 0) return null;

  const nearest = nearestWithin(results, lat, lon, maxDistNm);
  if (!nearest) return null;

  return {
    id: nearest.waypointId,
    latitude: nearest.lat,
    longitude: nearest.lon,
    region: nearest.region,
    description: nearest.description ?? '',
  };
}

/**
 * Get waypoints within geographic bounds (for viewport display)
 */
export function getWaypointsInBounds(
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  limit: number = 5000
): Waypoint[] {
  const db = getDb();
  const results = db
    .select()
    .from(waypoints)
    .where(
      sql`${waypoints.lat} BETWEEN ${minLat} AND ${maxLat}
          AND ${waypoints.lon} BETWEEN ${minLon} AND ${maxLon}`
    )
    .limit(limit)
    .all();

  return results.map((r) => ({
    id: r.waypointId,
    latitude: r.lat,
    longitude: r.lon,
    region: r.region,
    areaCode: r.areaCode,
    description: r.description ?? '',
  }));
}

/**
 * Each waypoint's position and region code in a box, for the auto-router: the rows of
 * `getWaypointsInBounds`, in the same order, without the columns the router does not read.
 */
export function getWaypointPositionsInBounds(
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  limit: number
): { id: string; areaCode: string; latitude: number; longitude: number }[] {
  return getDb()
    .select({
      id: waypoints.waypointId,
      areaCode: waypoints.areaCode,
      latitude: waypoints.lat,
      longitude: waypoints.lon,
    })
    .from(waypoints)
    .where(
      sql`${waypoints.lat} BETWEEN ${minLat} AND ${maxLat}
          AND ${waypoints.lon} BETWEEN ${minLon} AND ${maxLon}`
    )
    .limit(limit)
    .all();
}

// ============================================================================
// Airways Database Operations
// ============================================================================

/**
 * Clear all airways from database
 */
export function clearAirways(): void {
  const db = getDb();
  db.delete(airways).run();
}

/**
 * Batch insert airways into database
 */
export async function insertAirways(airwayList: AirwaySegment[]): Promise<void> {
  const db = getDb();

  const airwayArray = airwayList.map((a) => ({
    name: a.name,
    fromFix: a.fromFix,
    fromRegion: a.fromRegion,
    fromNavaidType: a.fromNavaidType,
    toFix: a.toFix,
    toRegion: a.toRegion,
    toNavaidType: a.toNavaidType,
    isHigh: a.isHigh,
    baseFl: a.baseFl,
    topFl: a.topFl,
    direction: a.direction,
  }));

  // Batch insert in chunks, yielding between them so the main process
  // stays responsive during a bulk load.
  const CHUNK_SIZE = 1000;
  for (let i = 0; i < airwayArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = airwayArray.slice(i, i + CHUNK_SIZE);
    db.insert(airways).values(chunk).run();
  }
}

/**
 * Get all airways from database
 */
export function getAllAirwaysFromDb(): AirwaySegment[] {
  const db = getDb();
  const results = db.select().from(airways).all();

  return results.map((r) => ({
    name: r.name,
    fromFix: r.fromFix,
    fromRegion: r.fromRegion,
    fromNavaidType: r.fromNavaidType as FixTypeNumber,
    toFix: r.toFix,
    toRegion: r.toRegion,
    toNavaidType: r.toNavaidType as FixTypeNumber,
    isHigh: r.isHigh,
    baseFl: r.baseFl,
    topFl: r.topFl,
    direction: r.direction as AirwayDirection,
  }));
}

/**
 * Get airway count from database
 */
export function getAirwayCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(airways).get();
  return result?.count ?? 0;
}

/**
 * Get airway segments by name (for flight plan route expansion)
 * Returns all segments of a specific airway
 */
export function getAirwaysByName(airwayName: string): AirwaySegment[] {
  const db = getDb();
  const results = db
    .select()
    .from(airways)
    // Segments shared by several airways are stored as "A31-A411"; match either name.
    .where(sql`'-' || ${airways.name} || '-' LIKE ${`%-${airwayName.toUpperCase()}-%`}`)
    .all();

  return results.map((r) => ({
    name: r.name,
    fromFix: r.fromFix,
    fromRegion: r.fromRegion,
    fromNavaidType: r.fromNavaidType as FixTypeNumber,
    toFix: r.toFix,
    toRegion: r.toRegion,
    toNavaidType: r.toNavaidType as FixTypeNumber,
    isHigh: r.isHigh,
    baseFl: r.baseFl,
    topFl: r.topFl,
    direction: r.direction as AirwayDirection,
  }));
}

// ============================================================================
// Airspaces Database Operations
// ============================================================================

/**
 * Clear all airspaces from database
 */
export function clearAirspaces(): void {
  const db = getDb();
  db.delete(airspaces).run();
}

/**
 * Calculate bounding box for airspace coordinates
 */
function calculateAirspaceBounds(
  coordinates: [number, number][]
): { minLat: number; maxLat: number; minLon: number; maxLon: number } | null {
  if (coordinates.length === 0) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const [lon, lat] of coordinates) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }

  return { minLat, maxLat, minLon, maxLon };
}

/**
 * Batch insert airspaces into database
 * Calculates and stores bounding box for efficient spatial queries
 */
export async function insertAirspaces(airspaceList: Airspace[]): Promise<void> {
  const db = getDb();

  const airspaceArray = airspaceList.map((a) => {
    const bounds = calculateAirspaceBounds(a.coordinates);
    return {
      name: a.name,
      airspaceClass: a.class,
      upperLimit: a.upperLimit,
      lowerLimit: a.lowerLimit,
      coordinates: JSON.stringify(a.coordinates),
      minLat: bounds?.minLat,
      maxLat: bounds?.maxLat,
      minLon: bounds?.minLon,
      maxLon: bounds?.maxLon,
    };
  });

  // Batch insert in chunks, yielding between them so the main process
  // stays responsive during a bulk load.
  const CHUNK_SIZE = 500;
  for (let i = 0; i < airspaceArray.length; i += CHUNK_SIZE) {
    if (i > 0) await yieldToEventLoop();
    const chunk = airspaceArray.slice(i, i + CHUNK_SIZE);
    db.insert(airspaces).values(chunk).run();
  }
}

/**
 * Get all airspaces from database
 */
export function getAllAirspacesFromDb(): Airspace[] {
  const db = getDb();
  const results = db.select().from(airspaces).all();

  return results.map((r) => ({
    name: r.name,
    class: r.airspaceClass as AirspaceClass,
    upperLimit: r.upperLimit ?? '',
    lowerLimit: r.lowerLimit ?? '',
    coordinates: JSON.parse(r.coordinates) as [number, number][],
  }));
}

/**
 * Get airspace count from database
 */
export function getAirspaceCount(): number {
  const db = getDb();
  const result = db.select({ count: count() }).from(airspaces).get();
  return result?.count ?? 0;
}

/**
 * Get airspaces that intersect with a geographic bounding box
 * Uses stored bounding box for efficient SQLite query (consistent with navaids/waypoints)
 */
export function getAirspacesInBounds(
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  limit: number = 1000
): Airspace[] {
  const db = getDb();

  // Query airspaces where bounding boxes overlap
  // An airspace's bbox overlaps query bbox if:
  // airspace.minLat <= query.maxLat AND airspace.maxLat >= query.minLat
  // AND airspace.minLon <= query.maxLon AND airspace.maxLon >= query.minLon
  const results = db
    .select()
    .from(airspaces)
    .where(
      sql`${airspaces.minLat} <= ${maxLat}
          AND ${airspaces.maxLat} >= ${minLat}
          AND ${airspaces.minLon} <= ${maxLon}
          AND ${airspaces.maxLon} >= ${minLon}`
    )
    .limit(limit)
    .all();

  return results.map((r) => ({
    name: r.name,
    class: r.airspaceClass as AirspaceClass,
    upperLimit: r.upperLimit ?? '',
    lowerLimit: r.lowerLimit ?? '',
    coordinates: JSON.parse(r.coordinates) as [number, number][],
  }));
}

/**
 * Get airspaces near a point (radius-based query using bounding box)
 * Consistent with getNavaidsInRadius pattern
 */
export function getAirspacesNearPoint(
  lat: number,
  lon: number,
  radiusNm: NauticalMiles = 50,
  limit: number = 1000
): Airspace[] {
  const { minLat, maxLat, minLon, maxLon } = boundsAroundPoint(lat, lon, radiusNm);

  return getAirspacesInBounds(minLat, maxLat, minLon, maxLon, limit);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Clear all nav data from database
 */
export function clearAllNavData(): void {
  const db = getDb();
  db.delete(navaids).run();
  db.delete(waypoints).run();
  db.delete(airways).run();
  db.delete(airspaces).run();
  db.delete(navFileMeta).run();
}

/**
 * Log cache status for debugging
 */
export function logNavCacheStatus(): void {
  logger.data.info(
    `Nav cache status: ${getNavaidCount()} navaids, ${getWaypointCount()} waypoints, ${getAirwayCount()} airways, ${getAirspaceCount()} airspaces`
  );
}

// ============================================================================
// SQL-Based Procedure Coordinate Resolver
// ============================================================================

/**
 * Runway end data for resolving runway waypoints (RW09, RW27L, etc.)
 */
export interface RunwayEndData {
  name: string;
  latitude: number;
  longitude: number;
}

export interface SqlResolverOptions {
  /** Airport coordinates for proximity-based fallback */
  airportLat?: number;
  airportLon?: number;
  /** Maximum distance in nm for fallback matching (default: 500nm) */
  maxFallbackDistanceNm?: NauticalMiles;
  /** Runway ends for resolving runway waypoints (RW09, RW27L, etc.) */
  runwayEnds?: RunwayEndData[];
}

/**
 * Create a procedure coordinate resolver that queries SQLite directly
 * instead of building in-memory maps. Much more memory efficient for
 * large datasets (200k+ waypoints, 50k+ navaids).
 *
 * @param options - Optional airport location for proximity fallback
 * @returns CoordResolver function that queries SQLite on each call
 */
export function createSqlCoordResolver(options?: SqlResolverOptions): CoordResolver {
  const airportLat = options?.airportLat;
  const airportLon = options?.airportLon;
  const maxFallbackDistance = options?.maxFallbackDistanceNm ?? 500;
  const runwayEnds = options?.runwayEnds;

  // Build runway end lookup map if runway data provided
  const runwayEndMap = new Map<string, RunwayEndData>();
  if (runwayEnds) {
    for (const end of runwayEnds) {
      // Store both with and without leading zeros for flexibility
      // RW09, RW9, RW09L, RW9L all map to the same end
      runwayEndMap.set(end.name.toUpperCase(), end);
    }
  }

  /**
   * Resolve runway waypoint from airport runway data
   * Handles formats like RW09, RW27L, RW09R, RW27C
   */
  function resolveRunwayWaypoint(fixId: string): Coordinates | null {
    if (runwayEnds === undefined || runwayEnds.length === 0) return null;

    // Parse runway waypoint: RW + 2 digits + optional L/C/R
    const match = fixId.match(/^RW(\d{2})([LCR])?$/i);
    if (!match?.[1]) return null;

    const runwayNumber = match[1];
    const suffix = match[2]?.toUpperCase() || '';
    const searchName = `${runwayNumber}${suffix}`;

    // Try exact match first
    const exactMatch = runwayEndMap.get(searchName);
    if (exactMatch) {
      return { latitude: exactMatch.latitude, longitude: exactMatch.longitude };
    }

    // Try without leading zero (e.g., "9" instead of "09")
    const noLeadingZero = runwayNumber.replace(/^0/, '') + suffix;
    const noZeroMatch = runwayEndMap.get(noLeadingZero);
    if (noZeroMatch) {
      return { latitude: noZeroMatch.latitude, longitude: noZeroMatch.longitude };
    }

    return null;
  }

  return (fixId: string, region: string, type: FixTypeCode): Coordinates | null => {
    const upperFixId = fixId.toUpperCase();
    const upperRegion = region.toUpperCase();

    // Runway waypoints (RW09, RW27L, etc.) - resolve from airport runway data
    if (upperFixId.startsWith('RW') && /^RW\d{2}[LRC]?$/.test(upperFixId)) {
      return resolveRunwayWaypoint(upperFixId);
    }

    // Fix type determines where to look first
    // V = VOR, N = NDB, D = DME
    if (type === 'V' || type === 'N' || type === 'D') {
      // VOR, NDB, or DME - look in navaids first (region-matched)
      const nav = getNavaidByIdRegion(upperFixId, upperRegion);
      if (nav) {
        return { latitude: nav.latitude, longitude: nav.longitude };
      }

      // Proximity-based fallback for navaids
      if (airportLat !== undefined && airportLon !== undefined) {
        const nearestNav = getNavaidNearestById(
          upperFixId,
          airportLat,
          airportLon,
          maxFallbackDistance
        );
        if (nearestNav) {
          return { latitude: nearestNav.latitude, longitude: nearestNav.longitude };
        }
      }
    }

    // Try waypoints with region match first
    const wp = getWaypointByIdRegion(upperFixId, upperRegion);
    if (wp) {
      return { latitude: wp.latitude, longitude: wp.longitude };
    }

    // Proximity-based fallback: find nearest waypoint within max distance
    if (airportLat !== undefined && airportLon !== undefined) {
      const nearestWp = getWaypointNearestById(
        upperFixId,
        airportLat,
        airportLon,
        maxFallbackDistance
      );
      if (nearestWp) {
        return { latitude: nearestWp.latitude, longitude: nearestWp.longitude };
      }
    }

    // Try navaids with region match
    const nav = getNavaidByIdRegion(upperFixId, upperRegion);
    if (nav) {
      return { latitude: nav.latitude, longitude: nav.longitude };
    }

    // Proximity-based fallback for navaids
    if (airportLat !== undefined && airportLon !== undefined) {
      const nearestNav = getNavaidNearestById(
        upperFixId,
        airportLat,
        airportLon,
        maxFallbackDistance
      );
      if (nearestNav) {
        return { latitude: nearestNav.latitude, longitude: nearestNav.longitude };
      }
    }

    return null;
  };
}

/**
 * Resolve a single fix ID to coordinates using SQLite queries
 * Convenience function for one-off lookups (flight plan entry, etc.)
 */
export function resolveFixCoordinates(
  fixId: string,
  region: string,
  type: FixTypeCode,
  airportLat?: number,
  airportLon?: number
): Coordinates | null {
  const resolver = createSqlCoordResolver({
    airportLat,
    airportLon,
    maxFallbackDistanceNm: 500,
  });
  return resolver(fixId, region, type);
}
