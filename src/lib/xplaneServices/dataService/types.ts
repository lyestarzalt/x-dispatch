/**
 * Types for X-Plane data service
 */
import type { NavDataSources } from './cycleInfo';

// ============================================================================
// Airport Types
// ============================================================================

/** Where the app's copy of an airport comes from: a Custom Scenery pack or X-Plane's own set. */
export type AirportSource = 'custom' | 'default' | 'unknown';

export interface AirportScenery {
  source: AirportSource;
  /** Folder name of the scenery pack, e.g. `KSEA Demo Area`; never a full path. */
  pack: string | null;
}

export interface Airport {
  /**
   * The code the airport is shown and searched by: X-Plane's own (`CAT5`), which
   * is the apt.dat header ID for most airports. Every lookup accepts it.
   */
  icao: string;
  /** The apt.dat header ID (`AT5`), only when `icao` is not it. */
  aptId?: string;
  iataCode?: string;
  name: string;
  lat: number;
  lon: number;
  type: 'land' | 'seaplane' | 'heliport';
  isCustom: boolean;
  runwayCount: number;
  surfaceType: 'paved' | 'unpaved' | 'water' | 'other';
  elevation: number;
  country: string;
  /** True when the airport's CIFP file holds at least one SID, STAR or approach. */
  hasProcedures: boolean;
  /**
   * ICAO aerodrome reference code letter (A–F) of the widest stand, from the
   * apt.dat 1301 rows. Absent when no stand carries a size.
   */
  maxStandCode?: string;
}

export interface AirportSourceBreakdown {
  globalAirports: number;
  customScenery: number;
  customSceneryPacks: number;
}

export interface ParsedAirportEntry {
  icao: string;
  name: string;
  lat: number;
  lon: number;
  type: 'land' | 'seaplane' | 'heliport';
  elevation?: number;
  runwayCount?: number;
  primarySurfaceType?: number;
  maxStandCode?: string;
  data: string;
  sourceFile: string;
  city?: string;
  country?: string;
  iataCode?: string;
  faaCode?: string;
  /** `1302 icao_code`: the airport's ICAO code, when its header ID is not it. */
  icaoCode?: string;
  /** `1302 local_code`: the code a national authority gave it. */
  localCode?: string;
  regionCode?: string;
  state?: string;
  transitionAlt?: number;
  transitionLevel?: string;
  towerServiceType?: string;
  driveOnLeft?: boolean;
  guiLabel?: string;
}

// ============================================================================
// Cache Types
// ============================================================================

export interface AptFileInfo {
  path: string;
  mtime: number;
}

export interface CacheCheckResult {
  needsReload: boolean;
  changedFiles: string[];
  newFiles: string[];
  deletedFiles: string[];
  /** The cache was written by an older scanner and must be rebuilt even if no file changed. */
  scannerChanged?: boolean;
}

// ============================================================================
// Load Status Types
// ============================================================================

export interface DataLoadStatus {
  xplanePath: string | null;
  pathValid: boolean;
  airports: {
    loaded: boolean;
    count: number;
    source: string | null;
    breakdown: AirportSourceBreakdown;
  };
  navaids: {
    loaded: boolean;
    count: number;
    byType: Record<string, number>;
    source: string | null;
  };
  waypoints: { loaded: boolean; count: number; source: string | null };
  airspaces: { loaded: boolean; count: number; source: string | null };
  airways: { loaded: boolean; count: number; source: string | null };
  atc: { loaded: boolean; count: number; source: string | null } | null;
  holds: { loaded: boolean; count: number; source: string | null } | null;
  aptMeta: { loaded: boolean; count: number; source: string | null } | null;
  sources: NavDataSources | null;
}

// ============================================================================
// Airport Progress Callback Types
// ============================================================================

export type AirportProgressEvent =
  | { phase: 'cache-check' }
  | { phase: 'cache-valid' }
  | { phase: 'cache-stale'; reason: 'first-launch' | 'scenery-changed' }
  | { phase: 'global'; parsed: number; estimated: number }
  | { phase: 'custom'; packIndex: number; packCount: number; packName: string }
  | { phase: 'inserting' }
  | { phase: 'done'; count: number; fromCache: boolean };

export type AirportProgressCallback = (event: AirportProgressEvent) => void;

export interface LoadStatusFlags {
  airports: boolean;
  navaids: boolean;
  waypoints: boolean;
  airspaces: boolean;
  airways: boolean;
  atc: boolean;
  holds: boolean;
  aptMeta: boolean;
}
