/**
 * Navigation Types
 * Consolidated types for all navigation data: navaids, waypoints, airways,
 * airspace, procedures (SID/STAR/Approach), holdings, and ATC.
 */
import type { Degrees, Feet, Knots, MagneticDegrees, Minutes, NauticalMiles } from '@/types/units';
import type { Coordinates, LonLatPath } from './geo';

// ============================================================================
// Common Enums - Used across multiple data types
// ============================================================================

/**
 * Fix type codes used in CIFP and airways
 * These indicate what kind of navigation point a fix is
 */
export type FixTypeCode =
  | 'A' // Airport
  | 'C' // Runway (in CIFP context)
  | 'D' // DME
  | 'E' // Enroute waypoint (fix)
  | 'N' // NDB
  | 'P' // Published waypoint (CIFP specific)
  | 'V'; // VOR

/**
 * Fix type codes as numbers (used in earth_awy.dat and earth_hold.dat)
 * Maps to NavaidRowCode for navaids, 11 = enroute waypoint
 */
export enum FixTypeNumber {
  NDB = 2,
  VOR = 3,
  LOC = 4,
  LOC_STANDALONE = 5,
  GS = 6,
  OM = 7,
  MM = 8,
  IM = 9,
  WAYPOINT = 11, // Enroute fix/waypoint
  DME_COMPONENT = 12, // DME component of a VOR/VORTAC/ILS — not parsed as its own navaid
  DME_STANDALONE = 13,
}

/**
 * Turn direction for procedures and holdings
 */
export type TurnDirection = 'L' | 'R';

// ============================================================================
// Navaid Types (earth_nav.dat)
// ============================================================================

/**
 * Row codes in earth_nav.dat file
 * Each code represents a different navaid type
 */
export enum NavaidRowCode {
  NDB = 2,
  VOR = 3,
  LOC = 4, // Localizer (ILS component)
  LOC_STANDALONE = 5,
  GS = 6, // Glideslope
  OM = 7, // Outer marker
  MM = 8, // Middle marker
  IM = 9, // Inner marker
  DME_COMPONENT = 12, // DME component of a VOR/VORTAC/ILS — not parsed as its own navaid
  DME_STANDALONE = 13, // Standalone DME, or the DME of an NDB-DME
  FPAP = 14, // Final approach path alignment point
  GLS = 15, // GBAS landing system
  LTP_FTP = 16, // Landing threshold point / Fictitious threshold point
}

/**
 * Human-readable navaid type names
 */
export type NavaidType =
  | 'VOR'
  | 'VORTAC'
  | 'VOR-DME'
  | 'NDB'
  | 'DME'
  | 'TACAN'
  | 'ILS'
  | 'LOC'
  | 'GS'
  | 'OM'
  | 'MM'
  | 'IM'
  | 'FPAP'
  | 'GLS'
  | 'LTP'
  | 'FTP';

/**
 * Navaid data from earth_nav.dat
 */
export interface Navaid extends Coordinates {
  type: NavaidType;
  id: string;
  name: string;
  elevation: Feet;
  frequency: number; // In Hz * 100 (e.g., 11550 = 115.50 MHz)
  range: NauticalMiles; // In nautical miles
  magneticVariation: Degrees;
  region: string; // ICAO region code (e.g., "DA" for Algeria)
  country: string;
  // ILS/LOC/GS specific
  bearing?: Degrees;
  associatedAirport?: string;
  associatedRunway?: string;
  glidepathAngle?: Degrees;
  course?: Degrees;
  // FPAP/LTP specific
  lengthOffset?: number;
  thresholdCrossingHeight?: number;
  refPathIdentifier?: string;
  approachPerformance?: 'LP' | 'LPV' | 'APV-II' | 'GLS';
}

// ============================================================================
// Waypoint Types (earth_fix.dat)
// ============================================================================

/**
 * Waypoint/fix type from earth_fix.dat
 */
export type WaypointType = 'ENRT'; // Currently only enroute fixes in the file

/**
 * Waypoint/fix data from earth_fix.dat
 */
export interface Waypoint extends Coordinates {
  id: string;
  region: string; // ICAO region code
  areaCode: string; // Area code for grouping
  description: string;
}

// ============================================================================
// Airway Types (earth_awy.dat)
// ============================================================================

/**
 * Airway direction codes
 * 0 = bidirectional, 1 = forward only, 2 = backward only
 */
export type AirwayDirection = 0 | 1 | 2;

/**
 * Airway segment from earth_awy.dat
 * Each segment connects two fixes along an airway
 */
export interface AirwaySegment {
  name: string;
  fromFix: string;
  fromRegion: string;
  fromNavaidType: FixTypeNumber;
  toFix: string;
  toRegion: string;
  toNavaidType: FixTypeNumber;
  isHigh: boolean; // true = high altitude (J/UJ airways), false = low (V/UV airways)
  direction: AirwayDirection;
  baseFl: number; // Base flight level
  topFl: number; // Top flight level
}

/**
 * Airway segment with resolved coordinates (for map display)
 */
export interface AirwaySegmentWithCoords {
  name: string;
  fromFix: string;
  toFix: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  isHigh: boolean;
  baseFl: number;
  topFl: number;
}

// ============================================================================
// Airspace Types (airspace.txt - OpenAir format)
// ============================================================================

/**
 * Airspace class codes
 */
export type AirspaceClass =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'CTR' // Control zone
  | 'TMA' // Terminal maneuvering area
  | 'R' // Restricted
  | 'P' // Prohibited
  | 'Q' // Danger
  | 'W' // Warning
  | 'GP' // Glider prohibited
  | 'OTHER';

/**
 * Airspace boundary from airspace.txt
 */
export interface Airspace {
  class: AirspaceClass;
  name: string;
  upperLimit: string; // e.g., "FL195", "5000ft", "UNL"
  lowerLimit: string; // e.g., "GND", "3500ft", "FL100"
  coordinates: LonLatPath; // Polygon boundary
}

// ============================================================================
// Procedure Types (CIFP/{ICAO}.dat)
// ============================================================================

/**
 * Procedure type
 */
export type ProcedureType = 'SID' | 'STAR' | 'APPROACH';

/**
 * CIFP route type codes
 * Determines how procedure legs are organized
 */
export enum CIFPRouteType {
  RUNWAY_TRANSITION = 1,
  COMMON_ROUTE = 2,
  ENROUTE_TRANSITION_COMMON = 3,
  ENROUTE_TRANSITION = 5,
  RUNWAY_TRANSITION_STAR = 6,
}

/**
 * Path terminator codes - how to fly each leg
 */
export type PathTerminator =
  | 'IF' // Initial Fix
  | 'TF' // Track to Fix
  | 'CF' // Course to Fix
  | 'DF' // Direct to Fix
  | 'FA' // Fix to Altitude
  | 'FC' // Track from Fix for Distance
  | 'FD' // Track from Fix to DME Distance
  | 'FM' // From Fix to Manual termination
  | 'CA' // Course to Altitude
  | 'CD' // Course to DME Distance
  | 'CI' // Course to Intercept
  | 'CR' // Course to Radial termination
  | 'RF' // Constant Radius Arc
  | 'AF' // Arc to Fix
  | 'VA' // Heading to Altitude
  | 'VD' // Heading to DME Distance
  | 'VI' // Heading to Intercept
  | 'VM' // Heading to Manual termination
  | 'VR' // Heading to Radial termination
  | 'PI' // Procedure Turn
  | 'HA' // Racetrack to Altitude
  | 'HF' // Racetrack to Fix
  | 'HM'; // Racetrack to Manual termination

/**
 * Altitude constraint descriptor
 */
export type AltitudeDescriptor =
  | '+' // At or above
  | '-' // At or below
  | '@' // At exactly
  | 'B'; // Between (altitude1 and altitude2)

/**
 * Speed constraint descriptor (ARINC 424 5.261) - blank/'@' means "at", not encoded separately.
 */
export type SpeedDescriptor =
  | '+' // At or above
  | '-'; // At or below

/**
 * Altitude constraint for procedure waypoints
 */
export interface AltitudeConstraint {
  descriptor: AltitudeDescriptor;
  altitude1: Feet | null; // Primary altitude, always feet
  altitude2: Feet | null; // Secondary altitude (for 'B' between constraint), always feet
  /** The source encoded a flight level ("FL060"), shown as FL60 on charts. */
  isFlightLevel?: boolean;
}

/**
 * Waypoint within a procedure (SID/STAR/Approach)
 */
export interface ProcedureWaypoint {
  fixId: string;
  fixRegion: string;
  fixType: FixTypeCode;
  pathTerminator: PathTerminator;
  course: MagneticDegrees | null; // Magnetic course in degrees
  distance: NauticalMiles | null; // Distance in nautical miles (never the hold/route time encoding)
  altitude: AltitudeConstraint | null;
  speed: Knots | null; // Speed constraint in knots (ARINC 424 SPEED_LIMIT, not TRANS_ALT)
  speedDescriptor: SpeedDescriptor | null;
  turnDirection: TurnDirection | null;
  /**
   * The turn must be flown in `turnDirection`, also when that is the long way round to the
   * new course (ARINC 424 "turn direction valid"). Absent or false: the direction is advice
   * for a turn of 135 degrees or more, and the short way is flown otherwise.
   */
  turnDirectionValid?: boolean;
  /** Recommended navaid for the leg (AF arc station, CF/CI/CR/PI reference) - ident + region. */
  recNavaid: string | null;
  recNavaidRegion: string | null;
  /** Bearing from the recommended navaid, degrees. For AF legs, the arc's terminating radial. */
  theta: number | null;
  /** Distance from the recommended navaid, NM. For AF legs, this *is* the arc radius. */
  rho: number | null;
  /**
   * RF-leg constant radius, NM, straight from the file's ARC_RADIUS field. Unverified scale -
   * atools itself never reads this field, preferring to derive the radius geometrically from
   * the resolved center fix distance. Treat as a fallback only, not authoritative.
   */
  arcRadius: number | null;
  /**
   * Arc/hold center fix - ident + region. Only populated for RF legs (ARINC 424 5.144); the same
   * file column is reused for an unrelated TAA reference point on other leg types, so it is left
   * null there to avoid propagating that noise as a fake "center".
   */
  centerFix: string | null;
  centerFixRegion: string | null;
  /** Vertical path angle, degrees (negative = descent). Populated on RNP/RNAV final legs. */
  verticalAngle: number | null;
  /** Required Navigation Performance, NM, when the leg publishes one. */
  rnp: number | null;
  /** Hold/route leg time, minutes (ARINC 424 "T"-prefixed RTE_DIST_HOLD_DIST_TIME encoding). */
  holdTimeMin: Minutes | null;
  /**
   * This leg is part of the missed approach. Not a route-type distinction - the file flags only
   * the Missed Approach Point itself (DESC_CODE's 3rd character, 'M'); every later leg in the
   * same procedure inherits it forward during parsing.
   */
  isMissedApproach: boolean;
  /**
   * The fix is an initial approach fix (DESC_CODE's 4th character: A, C with a hold, D when it
   * is also the final approach course fix). An approach with none starts on radar vectors.
   */
  isInitialApproachFix?: boolean;
}

/**
 * Procedure waypoint with resolved coordinates
 */
export interface ResolvedProcedureWaypoint extends ProcedureWaypoint {
  latitude?: number;
  longitude?: number;
  resolved: boolean;
  /** Resolved position of `recNavaid`, when present and found. */
  recNavaidLatitude?: number;
  recNavaidLongitude?: number;
  /** Resolved position of `centerFix`, when present and found. */
  centerFixLatitude?: number;
  centerFixLongitude?: number;
}

/**
 * Complete procedure (SID, STAR, or Approach)
 */
export interface Procedure {
  type: ProcedureType;
  name: string;
  runway: string | null; // null for "ALL" runways
  transition: string | null; // Enroute transition name
  /** Approaches: the ARINC 424 route-type letter of the final approach (I = ILS, R = RNAV...). */
  approachType?: string;
  /** Approaches: ARINC 424 route qualifier 2 of the final approach ('P' marks an RNP AR). */
  approachQualifier2?: string;
  /** A helicopter procedure (ARINC 424 route qualifier `H`, or any procedure of a heliport). */
  helicopter?: boolean;
  /**
   * Read from the FAA's own coded procedures, not from X-Plane's data, so the simulator does
   * not know it (GitHub #432).
   */
  faaOnly?: boolean;
  /** Approaches: an ILS the FAA charts as ILS OR LOC, from its chart list (d-tpp_Metafile.xml). */
  orLocalizer?: boolean;
  /** SIDs: one the FAA charts as an obstacle departure, from its chart list (d-tpp_Metafile.xml). */
  obstacle?: boolean;
  /** SIDs and STARs: one the FAA's chart title marks (RNAV), from the same file. */
  rnav?: boolean;
  /**
   * Built by the planner from the pilot's own figures, in no navigation data: a saved plan
   * lists its fix by coordinates and does not name the procedure.
   */
  custom?: boolean;
  waypoints: ProcedureWaypoint[];
}

/**
 * Procedure with resolved waypoint coordinates
 */
export interface ResolvedProcedure extends Omit<Procedure, 'waypoints'> {
  waypoints: ResolvedProcedureWaypoint[];
}

/** One runway end as the airport's CIFP file records it (its `RWY` line). */
export interface CifpRunwayEnd extends Coordinates {
  /** Two digits and an optional side: `08L`. */
  name: string;
  /** Elevation of the landing threshold. */
  thresholdElevationFt: Feet;
  /** Published slope seen from this end, in percent, uphill positive; null when not given. */
  gradientPercent: number | null;
}

/**
 * All procedures for an airport
 */
export interface AirportProcedures {
  icao: string;
  sids: Procedure[];
  stars: Procedure[];
  approaches: Procedure[];
  /** The runway ends the CIFP file lists. */
  runways?: CifpRunwayEnd[];
}

/**
 * All procedures with resolved coordinates
 */
export interface ResolvedAirportProcedures {
  icao: string;
  sids: ResolvedProcedure[];
  stars: ResolvedProcedure[];
  approaches: ResolvedProcedure[];
  /** The runway ends the CIFP file lists. */
  runways?: CifpRunwayEnd[];
}

// ============================================================================
// Holding Pattern Types (earth_hold.dat)
// ============================================================================

/**
 * Holding pattern from earth_hold.dat
 */
export interface HoldingPattern {
  fixId: string;
  fixRegion: string;
  airport: string;
  fixType: FixTypeNumber;
  inboundCourse: MagneticDegrees; // Magnetic course
  legTime: Minutes; // Minutes
  legDistance: NauticalMiles; // Nautical miles (0 if time-based)
  turnDirection: TurnDirection;
  minAlt: Feet; // Minimum altitude in feet
  maxAlt: Feet; // Maximum altitude in feet
  speedKts: Knots; // Maximum speed in knots
}

// ============================================================================
// ATC Types (atc.dat - Navigraph only)
// ============================================================================

/**
 * ATC facility role
 */
export type ATCRole = 'ctr' | 'tracon' | 'app' | 'twr' | 'gnd' | 'del';

/**
 * ATC controller/facility from atc.dat
 */
export interface ATCController {
  name: string;
  facilityId: string;
  role: ATCRole;
  frequencies: number[]; // MHz (e.g. 120.45)
  /** Airports this facility explicitly serves (the block's ICAO lines). */
  icaos?: string[];
  /** Sector shelves; a TRACON or centre often has several stacked polygons. */
  airspaces: ATCAirspace[];
}

export interface ATCAirspace {
  minAlt: Feet; // ft
  maxAlt: Feet; // ft
  polygon: LonLatPath;
}

// ============================================================================
// Airport Metadata (earth_aptmeta.dat)
// ============================================================================

/**
 * Airport class from aptmeta
 */
export type AirportClass = 'C' | 'P'; // C = civil, P = ?

/**
 * Airport metadata from earth_aptmeta.dat
 */
export interface AirportMetadata extends Coordinates {
  icao: string;
  region: string;
  elevation: Feet;
  airportClass: AirportClass;
  longestRunway: Feet; // In feet
  ifrCapable: boolean;
  transitionAlt: Feet; // Transition altitude in feet
  transitionLevel: string; // e.g., "FL180"
}

// ============================================================================
// Utility Types
// ============================================================================

/**
 * Coordinate resolver function signature
 * Used to look up coordinates for fix IDs
 */
export type CoordResolver = (
  fixId: string,
  region: string,
  type: FixTypeCode
) => Coordinates | null;

/**
 * Mapping from FixTypeCode to human-readable description
 */
export const FIX_TYPE_LABELS: Record<FixTypeCode, string> = {
  A: 'Airport',
  C: 'Runway',
  D: 'DME',
  E: 'Waypoint',
  N: 'NDB',
  P: 'Published Fix',
  V: 'VOR',
};

/**
 * Mapping from PathTerminator to human-readable description
 */
export const PATH_TERMINATOR_LABELS: Record<PathTerminator, string> = {
  IF: 'Initial Fix',
  TF: 'Track to Fix',
  CF: 'Course to Fix',
  DF: 'Direct to Fix',
  FA: 'Fix to Altitude',
  FC: 'Track from Fix for Distance',
  FD: 'Track from Fix to DME Distance',
  FM: 'From Fix to Manual',
  CA: 'Course to Altitude',
  CD: 'Course to DME Distance',
  CI: 'Course to Intercept',
  CR: 'Course to Radial',
  RF: 'Constant Radius Arc',
  AF: 'Arc to Fix',
  VA: 'Heading to Altitude',
  VD: 'Heading to DME Distance',
  VI: 'Heading to Intercept',
  VM: 'Heading to Manual',
  VR: 'Heading to Radial',
  PI: 'Procedure Turn',
  HA: 'Racetrack to Altitude',
  HF: 'Racetrack to Fix',
  HM: 'Racetrack to Manual',
};
