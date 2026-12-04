/**
 * The navdata reads the auto-router makes, on a database handle passed in. Nothing here
 * imports Electron or the logger, so the auto-route worker thread can run them on its own
 * connection; `navCache` runs the same functions on the main process's handle.
 */
import { sql } from 'drizzle-orm';
import type { SqliteDatabase } from '@/lib/db/client';
import { airspaces, airways, navaids, waypoints } from '@/lib/db/schema';
import type * as schema from '@/lib/db/schema';
import type { RouterData } from '@/lib/flightplan/builder/autoRouter';
import type {
  Airspace,
  AirspaceClass,
  AirwayDirection,
  AirwaySegment,
  FixTypeNumber,
  Navaid,
} from '@/types/navigation';

export type NavDatabase = SqliteDatabase<typeof schema>;

/** A waypoint as the router needs it: position and the ICAO region code airways name it by. */
export interface WaypointPosition {
  id: string;
  areaCode: string;
  latitude: number;
  longitude: number;
}

export function allAirways(db: NavDatabase): AirwaySegment[] {
  return db
    .select()
    .from(airways)
    .all()
    .map((r) => ({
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

/** The rows of a full waypoint query in a box, in its order, with only the router's columns. */
export function waypointPositionsInBounds(
  db: NavDatabase,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  limit: number
): WaypointPosition[] {
  return db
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

/** Navaids in a box, optionally of the given types (VOR, NDB, DME, ...). */
export function navaidsInBounds(
  db: NavDatabase,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  types: string[] | undefined,
  limit: number
): Navaid[] {
  return db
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
    .limit(limit)
    .all()
    .map((r) => ({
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

/** Airspaces whose stored bounding box overlaps the query box. */
export function airspacesInBounds(
  db: NavDatabase,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
  limit: number
): Airspace[] {
  return db
    .select()
    .from(airspaces)
    .where(
      sql`${airspaces.minLat} <= ${maxLat}
          AND ${airspaces.maxLat} >= ${minLat}
          AND ${airspaces.minLon} <= ${maxLon}
          AND ${airspaces.maxLon} >= ${minLon}`
    )
    .limit(limit)
    .all()
    .map((r) => ({
      name: r.name,
      class: r.airspaceClass as AirspaceClass,
      upperLimit: r.upperLimit ?? '',
      lowerLimit: r.lowerLimit ?? '',
      coordinates: JSON.parse(r.coordinates) as [number, number][],
    }));
}

/** The router's reads on one database handle, as the worker thread uses them. */
export function routerDataOn(db: NavDatabase): RouterData {
  return {
    airways: () => allAirways(db),
    waypointsInBounds: (minLat, maxLat, minLon, maxLon, limit) =>
      waypointPositionsInBounds(db, minLat, maxLat, minLon, maxLon, limit),
    navaidsInBounds: (minLat, maxLat, minLon, maxLon, types, limit) =>
      navaidsInBounds(db, minLat, maxLat, minLon, maxLon, types, limit),
    airspacesInBounds: (minLat, maxLat, minLon, maxLon, limit) =>
      airspacesInBounds(db, minLat, maxLat, minLon, maxLon, limit),
  };
}
