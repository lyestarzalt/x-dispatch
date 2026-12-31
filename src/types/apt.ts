/**
 * Airport Types - apt.dat parsing types
 * All types related to X-Plane airport data format
 */
import type { Feet, Meters, TrueDegrees } from '@/types/units';
import type { Coordinates, LonLatPath, LonLatPolygon } from './geo';

// ============================================================================
// Row Codes - apt.dat line type identifiers
// ============================================================================

export enum RowCode {
  AIRPORT_HEADER = 1,
  SEAPLANE_HEADER = 16,
  HELIPORT_HEADER = 17,
  TOWER_LOCATION = 14,
  START_LOCATION_LEGACY = 15,
  BEACON = 18,
  WINDSOCK = 19,
  // Legacy 25 kHz frequency rows (apt.dat 1000 spec). Per the 1200 spec,
  // these are ignored when the matching 1050-1056 rows exist for the
  // same airport.
  FREQUENCY_AWOS = 50, // ATIS / AWOS / ASOS (recorded)
  FREQUENCY_CTAF = 51, // Unicom (US), CTAF (US), Radio (UK)
  FREQUENCY_DELIVERY = 52, // Clearance Delivery
  FREQUENCY_GROUND = 53, // Ground
  FREQUENCY_TOWER = 54, // Tower
  FREQUENCY_APPROACH = 55, // Approach
  FREQUENCY_DEPARTURE = 56, // Departure (NOT Center — apt.dat has no Center row)
  // Modern 8.33 kHz frequency rows (apt.dat 1130+ spec). Same seven roles,
  // 3-decimal precision instead of 2.
  FREQUENCY_AWOS_833 = 1050,
  FREQUENCY_CTAF_833 = 1051,
  FREQUENCY_DELIVERY_833 = 1052,
  FREQUENCY_GROUND_833 = 1053,
  FREQUENCY_TOWER_833 = 1054,
  FREQUENCY_APPROACH_833 = 1055,
  FREQUENCY_DEPARTURE_833 = 1056,
  TAXI_SIGN = 20,
  LAND_RUNWAY = 100,
  WATER_RUNWAY = 101,
  HELIPAD = 102,
  TAXIWAY = 110,
  FREE_CHAIN = 120,
  BOUNDARY = 130,
  LINE_SEGMENT = 111,
  LINE_CURVE = 112,
  RING_SEGMENT = 113,
  RING_CURVE = 114,
  END_SEGMENT = 115,
  END_CURVE = 116,
  TAXI_NETWORK_HEADER = 1200,
  TAXI_NETWORK_NODE = 1201,
  TAXI_NETWORK_EDGE = 1202,
  TAXI_NETWORK_ACTIVE_ZONE = 1204,
  TAXI_NETWORK_TRUCK_EDGE = 1206,
  START_LOCATION_NEW = 1300,
  TRUCK_PARKING = 1400,
  TRUCK_DESTINATION = 1401,
  START_LOCATION_METADATA = 1301,
  METADATA = 1302,
}

// ============================================================================
// Line Types - Painted markings
// ============================================================================

export enum LineType {
  NONE = 0,
  SOLID_YELLOW = 1,
  BROKEN_YELLOW = 2,
  DOUBLE_SOLID_YELLOW = 3,
  RUNWAY_HOLD = 4,
  OTHER_HOLD = 5,
  ILS_HOLD = 6,
  ILS_CRITICAL_CENTERLINE = 7,
  SEPARATED_BROKEN_YELLOW = 8,
  SEPARATED_DOUBLE_BROKEN_YELLOW = 9,
  WIDE_SOLID_YELLOW = 10,
  WIDE_ILS_CRITICAL_CENTERLINE = 11,
  WIDE_RUNWAY_HOLD = 12,
  WIDE_OTHER_HOLD = 13,
  WIDE_ILS_HOLD = 14,
  SOLID_YELLOW_WITH_BLACK_BORDER = 51,
  BROKEN_YELLOW_WITH_BLACK_BORDER = 52,
  DOUBLE_SOLID_YELLOW_WITH_BLACK_BORDER = 53,
  RUNWAY_HOLD_WITH_BLACK_BORDER = 54,
  OTHER_HOLD_WITH_BLACK_BORDER = 55,
  ILS_HOLD_WITH_BLACK_BORDER = 56,
  ILS_CRITICAL_CENTERLINE_WITH_BLACK_BORDER = 57,
  SEPARATED_BROKEN_YELLOW_WITH_BLACK_BORDER = 58,
  SEPARATED_DOUBLE_BROKEN_YELLOW_WITH_BLACK_BORDER = 59,
  WIDE_SOLID_YELLOW_WITH_BLACK_BORDER = 60,
  WIDE_ILS_CRITICAL_CENTERLINE_WITH_BLACK_BORDER = 61,
  WIDE_RUNWAY_HOLD_WITH_BLACK_BORDER = 62,
  WIDE_OTHER_HOLD_WITH_BLACK_BORDER = 63,
  WIDE_ILS_HOLD_WITH_BLACK_BORDER = 64,
  VERY_WIDE_YELLOW = 19,
  SOLID_WHITE = 20,
  CHEQUERED_WHITE = 21,
  BROKEN_WHITE = 22,
  SHORT_BROKEN_WHITE = 23,
  WIDE_SOLID_WHITE = 24,
  WIDE_BROKEN_WHITE = 25,
  SOLID_RED = 30,
  BROKEN_RED = 31,
  WIDE_SOLID_RED = 32,
  SOLID_ORANGE = 40,
  SOLID_BLUE = 41,
  SOLID_GREEN = 42,
  SOLID_WHITE_WITH_BLACK_BORDER = 70,
  CHEQUERED_WHITE_WITH_BLACK_BORDER = 71,
  BROKEN_WHITE_WITH_BLACK_BORDER = 72,
  SHORT_BROKEN_WHITE_WITH_BLACK_BORDER = 73,
  WIDE_SOLID_WHITE_WITH_BLACK_BORDER = 74,
  WIDE_BROKEN_WHITE_WITH_BLACK_BORDER = 75,
  SOLID_RED_WITH_BLACK_BORDER = 80,
  BROKEN_RED_WITH_BLACK_BORDER = 81,
  WIDE_SOLID_RED_WITH_BLACK_BORDER = 82,
  SOLID_ORANGE_WITH_BLACK_BORDER = 90,
  SOLID_BLUE_WITH_BLACK_BORDER = 91,
  SOLID_GREEN_WITH_BLACK_BORDER = 92,
}

// ============================================================================
// Lighting Types
// ============================================================================

export enum LineLightingType {
  NONE = 0,
  GREEN_BIDIRECTIONAL_LIGHTS = 101,
  BLUE_OMNIDIRECTIONAL_LIGHTS = 102,
  AMBER_UNIDIRECTIONAL_LIGHTS = 103,
  AMBER_UNIDIRECTIONAL_PULSATING_LIGHTS = 104,
  ALTERNATING_AMBER_GREEN_BIDIRECTIONAL_LIGHTS = 105,
  RED_OMNIDIRECTIONAL_LIGHTS = 106,
  GREEN_UNIDIRECTIONAL_LIGHTS = 107,
  ALTERNATING_AMBER_GREEN_UNIDIRECTIONAL_LIGHTS = 108,
}

// ============================================================================
// Surface Types
// ============================================================================

export enum SurfaceType {
  ASPHALT = 1,
  CONCRETE = 2,
  TURF_OR_GRASS = 3,
  DIRT = 4,
  GRAVEL = 5,
  DRY_LAKEBED = 12,
  WATER_RUNWAY = 13,
  SNOW_OR_ICE = 14,
  TRANSPARENT = 15,
}

export enum ShoulderSurfaceType {
  NONE = 0,
  ASPHALT = 1,
  CONCRETE = 2,
}

// ============================================================================
// Runway Types
// ============================================================================

export enum RunwayMarking {
  NONE = 0,
  VISUAL = 1,
  NON_PRECISION = 2,
  PRECISION = 3,
  UK_NON_PRECISION = 4,
  UK_PRECISION = 5,
  EASA_NON_PRECISION = 6,
  EASA_PRECISION = 7,
}

export enum ApproachLighting {
  NONE = 0,
  ALSF_I = 1,
  ALSF_II = 2,
  CALVERT = 3,
  CALVERT_II = 4,
  SSALR = 5,
  SSALF = 6,
  SALS = 7,
  MALSR = 8,
  MALSF = 9,
  MALS = 10,
  ODALS = 11,
  RAIL = 12,
}

export enum RunwayEndIdentifierLights {
  NONE = 0,
  OMNIDIRECTIONAL_REIL = 1,
  UNIDIRECTIONAL_REIL = 2,
}

export enum SignSize {
  SMALL = 1,
  MEDIUM = 2,
  LARGE = 3,
  LARGE_DISTANCE_REMAINING = 4,
  SMALL_DISTANCE_REMAINING = 5,
}

/**
 * ATC communication role in apt.dat. Maps 1:1 to the seven row codes
 * (50-56 legacy / 1050-1056 modern) defined by the apt.dat 1200 spec.
 *
 * Note: apt.dat has no "Center" (ARTCC) row code — that label was a bug
 * in earlier versions of this codebase. CENTER frequencies come from
 * VATSIM, not apt.dat.
 *
 * Note: "Unicom" and "CTAF" are the same row code (51 / 1051) — different
 * regional names for the same role. We keep the single CTAF identifier.
 */
export enum FrequencyType {
  AWOS = 'AWOS', // ATIS / AWOS / ASOS — recorded
  CTAF = 'CTAF', // Unicom / CTAF / Radio
  DELIVERY = 'DELIVERY', // Clearance Delivery
  GROUND = 'GROUND',
  TOWER = 'TOWER',
  APPROACH = 'APPROACH',
  DEPARTURE = 'DEPARTURE',
}

// ============================================================================
// Airport Feature Interfaces
// ============================================================================

export interface Pavement {
  surface_type: SurfaceType;
  smoothness: number;
  texture_orientation: number;
  name: string;
  coordinates: LonLatPath;
  holes?: LonLatPolygon;
}

export interface LinearFeature {
  name: string;
  painted_line_type: LineType;
  lighting_line_type: LineLightingType;
  coordinates: LonLatPath;
}

export interface RunwayEnd extends Coordinates {
  name: string;
  dthr_length: Meters;
  overrun_length: Meters;
  marking: RunwayMarking;
  lighting: ApproachLighting;
  tdz_lighting: boolean;
  reil: RunwayEndIdentifierLights;
}

export interface Runway {
  width: Meters;
  surface_type: SurfaceType;
  shoulder_surface_type: ShoulderSurfaceType;
  shoulder_width: Meters;
  smoothness: number;
  centerline_lights: boolean;
  edge_lights: boolean;
  auto_distance_remaining_signs: boolean;
  ends: [RunwayEnd, RunwayEnd];
  /**
   * Position among the runway-type starts (land runways, water runways and
   * helipads) in apt.dat file order. X-Plane numbers its runway start
   * positions this way, so this is the row part of its `row_end` index.
   */
  startRow?: number;
}

export interface WaterRunwayEnd extends Coordinates {
  name: string;
}

/** Water runway (row code 101): a lane on a lake or bay, no markings or lights. */
export interface WaterRunway {
  width: Meters;
  /** Buoys mark the lane perimeter. */
  perimeter_buoys: boolean;
  ends: [WaterRunwayEnd, WaterRunwayEnd];
  /**
   * Position among the runway-type starts (land runways, water runways and
   * helipads) in apt.dat file order. X-Plane numbers its runway start
   * positions this way, so this is the row part of its `row_end` index.
   */
  startRow?: number;
}

export interface StartupLocation extends Coordinates {
  heading: TrueDegrees;
  location_type: string;
  airplane_types: string;
  name: string;
  // 1301 metadata (optional - not all airports have this)
  /** ICAO aircraft width code: A, B, C, D, E, F */
  icaoWidthCode?: string;
  /** Operation type: none, general_aviation, airline, cargo, military */
  operationType?: string;
  /** Airlines permitted to use this ramp (3-letter codes like AAL, SWA) */
  airlines?: string[];
}

export interface Windsock extends Coordinates {
  illuminated: boolean;
  name: string;
}

export interface Sign extends Coordinates {
  heading: TrueDegrees;
  size: SignSize;
  text: string;
}

export interface LineProps {
  painted_line_type?: number;
  lighting_line_type?: number;
}

export interface CoordLineType {
  lineType: number;
  lightType: number;
}

export interface ParsedPath {
  coordinates: LonLatPath;
  properties: LineProps;
  lineTypes?: CoordLineType[];
  isHole?: boolean;
}

export interface Frequency {
  type: FrequencyType;
  frequency: number;
  name: string;
}

export interface TowerLocation extends Coordinates {
  /** The viewpoint's height above the ground under it. */
  height: Feet;
  name: string;
}

export interface Beacon extends Coordinates {
  type: number;
  name: string;
}

export interface Helipad extends Coordinates {
  name: string;
  heading: TrueDegrees;
  length: Meters;
  width: Meters;
  surface_type: SurfaceType;
  /**
   * Position among the runway-type starts (land runways, water runways and
   * helipads) in apt.dat file order. X-Plane numbers its runway start
   * positions this way, so this is the row part of its `row_end` index.
   */
  startRow?: number;
}

export interface TaxiwayFeature {
  surface: number;
  smoothness: number;
  orientation: number;
  paths: ParsedPath[];
}

export interface BoundaryFeature {
  paths: ParsedPath[];
}

// ============================================================================
// Taxi Network — row codes 1200–1401
// ============================================================================

/** Node usage in the taxi network (row code 1201 field 3) */
export type TaxiNodeUsage = 'init' | 'dest' | 'both' | 'junc';

/** Taxiway width class A–F (row code 1202 restriction field, per apt.dat 1200 spec) */
export type TaxiWidthClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

/** Active zone type (row code 1204 field 1) */
export type ActiveZoneType = 'departure' | 'arrival' | 'ils';

export interface TaxiNode {
  id: number;
  latitude: number;
  longitude: number;
  usage: TaxiNodeUsage;
  /** Optional object name or marker (e.g. 'apron_light.obj', '_stop') */
  name?: string;
}

/** Active zone — runway conflict area for a taxi edge (row code 1204) */
export interface ActiveZone {
  type: ActiveZoneType;
  /** Runway identifiers this zone conflicts with (e.g. ['05', '23']) */
  runways: string[];
}

export interface TaxiEdge {
  fromNodeId: number;
  toNodeId: number;
  direction: 'oneway' | 'twoway';
  /** Taxiway width class, or 'runway' for runway edges */
  widthClass: TaxiWidthClass | 'runway';
  /** Taxiway/runway name (e.g. 'A6', '25R') */
  name: string;
  /** Active zones for this edge (runway conflicts, ILS-critical areas) */
  activeZones?: ActiveZone[];
}

/** Ground truck route edge (row code 1206) — reuses taxi network nodes */
export interface TruckEdge {
  fromNodeId: number;
  toNodeId: number;
  direction: 'oneway' | 'twoway';
  /** Optional route name */
  name?: string;
}

/** Ground truck parking location (row code 1400) */
export interface TruckParking {
  latitude: number;
  longitude: number;
  heading: TrueDegrees;
  type: string;
  /** 0–10 for baggage_train, 0 otherwise */
  extra: number;
  /** Name of parking location */
  name?: string;
}

/** Ground truck destination (row code 1401) */
export interface TruckDestination {
  latitude: number;
  longitude: number;
  heading: TrueDegrees;
  /** Pipe-separated types in raw data, stored as array */
  types: string[];
  /** Name of destination */
  name?: string;
}

export interface TaxiNetwork {
  nodes: TaxiNode[];
  edges: TaxiEdge[];
  truckEdges: TruckEdge[];
  truckParkings: TruckParking[];
  truckDestinations: TruckDestination[];
}

// ============================================================================
// Parsed Airport - Complete parsed apt.dat airport data
// ============================================================================

export interface ParsedAirport {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  elevation: Feet;
  metadata: Record<string, string>;
  runways: Runway[];
  waterRunways: WaterRunway[];
  taxiways: TaxiwayFeature[];
  boundaries: BoundaryFeature[];
  /** @deprecated Unused, kept for compatibility */
  lines: never[];
  startupLocations: StartupLocation[];
  windsocks: Windsock[];
  signs: Sign[];
  pavements: Pavement[];
  linearFeatures: LinearFeature[];
  frequencies: Frequency[];
  towerLocation?: TowerLocation;
  beacon?: Beacon;
  helipads: Helipad[];
  taxiNetwork?: TaxiNetwork;
  /** Path to the apt.dat source file (set after parsing, from DB metadata) */
  sourceFile?: string;
}
