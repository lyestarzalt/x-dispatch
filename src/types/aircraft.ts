/**
 * Aircraft Types - Aircraft and launch configuration types
 * All types related to aircraft, liveries, launch configuration
 */
import type { Feet, Knots, Pounds } from '@/types/units';
import type { Coordinates } from './geo';

// ============================================================================
// Aircraft Types
// ============================================================================

export interface Aircraft {
  path: string;
  name: string;
  icao: string;
  description: string;
  manufacturer: string;
  studio: string;
  author: string;
  /** Add-on version, from version.txt next to the .acf or acf/_version; empty when unknown */
  version: string;
  tailNumber: string;
  emptyWeight: Pounds;
  maxWeight: Pounds;
  maxFuel: Pounds;
  tankNames: string[];
  tankRatios: number[];
  /** X-Plane tank slot indices — maps each logical tank to its real slot (0-8) */
  tankIndices: number[];
  payloadStations: { name: string; maxWeight: number }[];
  /** Where the load and the fuel sit and the limits of the centre of gravity; absent when the file gives no limits. */
  balance?: AircraftBalance;
  isHelicopter: boolean;
  /**
   * The first engine's type as Plane Maker writes it: `RCP_CRB`/`RCP_INJ` piston,
   * `TRB_FRE`/`TRB_FIX` turbine, `JET_*` jet, `ELE`/`ELEC` electric. Empty when the file has
   * none; absent on an aircraft saved before the field existed.
   */
  engineType?: string;
  engineCount: number;
  propCount: number;
  vneKts: Knots;
  vnoKts: Knots;
  previewImage: string | null;
  thumbnailImage: string | null;
  liveries: Livery[];
  /** X-Plane version whose Plane Maker saved the .acf (12, 11), null when the header does not say. */
  xplaneVersion: number | null;
}

/** A point in the aircraft file's own frame: feet right, up and aft of its reference point. */
export type AcfPoint = [Feet, Feet, Feet];

/** A payload station's place, and whether people or cargo ride there (`acf/_fixed_role`). */
export interface LoadPlace {
  at: AcfPoint;
  kind: 'person' | 'cargo';
}

/** The aircraft's weight and balance as its file states it. */
export interface AircraftBalance {
  /** The empty aircraft's centre of gravity (`acf/_cgY`, `acf/_cgZ`). */
  emptyCg: AcfPoint;
  /** The forward and aft limits of the centre of gravity, aft of the reference point. */
  cgForward: Feet;
  cgAft: Feet;
  /** Each payload station's place, in the order of `payloadStations`. */
  stations: LoadPlace[];
  /** Each fuel tank's place, in the order of `tankNames`. */
  tanks: AcfPoint[];
}

export interface Livery {
  name: string;
  displayName: string;
  previewImage: string | null;
}

// ============================================================================
// Fuel & Payload Configuration
// ============================================================================

export interface FuelConfig {
  percentage: number;
  tankWeights: number[];
}

export interface PayloadConfig {
  stationWeights: number[];
}

// ============================================================================
// Weather Types
// ============================================================================

export interface WeatherPreset {
  name: string;
  definition: string;
}

// ============================================================================
// Time Configuration
// ============================================================================

export interface TimeConfig extends Coordinates {
  dayOfYear: number;
  timeInHours: number;
}

// ============================================================================
// Launch Configuration
// ============================================================================

export interface LaunchStartPosition {
  /** Note: Helipads use type 'runway' since X-Plane treats them identically */
  type: 'runway' | 'ramp';
  airport: string;
  position: string;
  index: number;
  /** X-Plane index - for ramps: number (sorted position); for runways/helipads: "row_end" string format */
  xplaneIndex?: number | string;
}

export interface LaunchConfig {
  aircraft: Aircraft;
  livery: string;
  fuel: FuelConfig;
  startPosition: LaunchStartPosition;
  time: TimeConfig;
  weather: WeatherPreset;
  startEngineRunning?: boolean;
}
