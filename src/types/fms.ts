import type { PlanStep } from '@/lib/flightplan/builder/stepClimbs';
import type { Feet, NauticalMiles, TrueDegrees } from '@/types/units';
import type { AltitudeConstraint } from './navigation';

/**
 * X-Plane FMS Flight Plan Types
 * Supports FMS v1100 format
 */

export type FMSWaypointType = 1 | 2 | 3 | 11 | 28;

export interface FMSWaypoint {
  type: FMSWaypointType;
  id: string;
  via: string; // ADEP, ADES, DRCT, or airway name
  altitude: Feet;
  latitude: number;
  longitude: number;
  /** Display only, never written to the file: the published constraint, "6000A", "FL100", "3000A/5000B". */
  constraintLabel?: string;
  /** Display only: the same constraint in structured form, for the vertical profile. */
  constraint?: AltitudeConstraint;
}

/** One end of a land runway: its threshold, true heading along the runway and the paved length. */
export interface RunwayEnd {
  name: string;
  latitude: number;
  longitude: number;
  headingDeg: TrueDegrees;
  lengthNm: NauticalMiles;
  /** Airport elevation from the apt.dat header, for climb-gradient math off the runway. */
  elevationFt?: Feet;
}

export interface FMSFlightPlan {
  version: number;
  cycle?: string;
  departure: {
    icao: string;
    runway?: string;
    sid?: string;
    sidTransition?: string;
  };
  arrival: {
    icao: string;
    runway?: string;
    star?: string;
    starTransition?: string;
    approach?: string;
    approachTransition?: string;
  };
  waypoints: FMSWaypoint[];
}

export interface FMSParseResult {
  success: boolean;
  data: FMSFlightPlan | null;
  error?: string;
}

// Chip types for UI rendering
export type FlightPlanChipType =
  'departure' | 'sid' | 'vor' | 'ndb' | 'fix' | 'latlon' | 'star' | 'arrival';

export interface FlightPlanChip {
  type: FlightPlanChipType;
  id: string;
  via?: string;
  altitude?: Feet;
  latitude?: number;
  longitude?: number;
  waypointIndex?: number; // Index in waypoints array for navigation
}

// ============================================================================
// Resolved/Enriched Flight Plan Types
// ============================================================================

/**
 * Enriched waypoint with data from our navigation database
 */
export interface EnrichedWaypoint extends FMSWaypoint {
  // Enrichment from DB lookup (undefined if not found)
  name?: string; // "CONSTANTINE VOR"
  frequency?: number; // 114.50 (for VOR/NDB)
  navaidType?: string; // "VOR-DME", "NDB", etc.
  region?: string; // ICAO region code "DA"
  /** The fix is an RNAV waypoint and nothing else, so the map draws the RNAV symbol. */
  rnav?: boolean;

  // Flight phase (SimBrief only)
  stage?: 'CLB' | 'CRZ' | 'DSC';

  // Resolution status
  found: boolean; // Was it found in our database?
}

/**
 * Flight plan with enriched waypoints and resolution metadata
 */
export interface EnrichedFlightPlan {
  // Original FMS data
  version: number;
  cycle?: string;
  departure: {
    icao: string;
    runway?: string;
    sid?: string;
    sidTransition?: string;
  };
  arrival: {
    icao: string;
    runway?: string;
    star?: string;
    starTransition?: string;
    approach?: string;
    approachTransition?: string;
  };

  // Enriched waypoints
  waypoints: EnrichedWaypoint[];

  /** Changes of cruise level filed in the route, placed on `waypoints`. */
  stepClimbs?: PlanStep[];

  // Alternate airport (SimBrief only)
  alternate?: { icao: string; latitude: number; longitude: number };

  /** Chosen runway ends so the drawn line leaves and joins the actual runway, not the airport datum. */
  runwayEnds?: { departure?: RunwayEnd; arrival?: RunwayEnd };
  /** Published direction of the first turn after take-off, from the SID. */
  firstTurn?: 'L' | 'R';
  /** Straight climb after the runway end before that turn, from the SID's course legs. */
  initialClimbNm?: NauticalMiles;
  /** Leg-by-leg geometry per chosen procedure, drawn in place of its fixes. */
  procedurePaths?: {
    via: string;
    path: { latitude: number; longitude: number }[];
    missedPath?: { latitude: number; longitude: number }[];
    /** Which procedure the path belongs to. An approach ends on the runway: no line to the airport. */
    kind?: 'sid' | 'star' | 'approach';
    /** Holds and procedure turns, drawn as their own shapes at their fix. */
    overlays?: {
      fixId: string;
      kind: 'holding' | 'procedureTurn';
      points: { latitude: number; longitude: number }[];
      missed?: boolean;
    }[];
    /** The distance and course written on each drawn leg; absent on paths with no coded legs. */
    legLabels?: {
      from: { latitude: number; longitude: number };
      to: { latitude: number; longitude: number };
      distanceNm: NauticalMiles | null;
      courseTrue: TrueDegrees | null;
      missed?: boolean;
    }[];
  }[];

  // Resolution summary
  resolution: {
    total: number;
    found: number;
    notFound: number;
    ourCycle?: string; // AIRAC cycle from our DB
    fmsCycle?: string; // AIRAC cycle from FMS file
    cycleMatch: boolean;
  };
}
