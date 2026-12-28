import type { CompactGeometry } from '@/lib/airportBuildings/compactGeometry';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';

/** One surface of a traffic model: its triangles and how it is drawn. */
export interface TrafficModelPiece extends CompactGeometry {
  doubleSided: boolean;
  /** The opacity below which it is cut away; null for one that blends. */
  cutoff: number | null;
}

/**
 * An aircraft of a multiplayer model package, ready for the map: metres about the point on the
 * ground under its origin (x right, y up, z aft), once with the gear down and once with it up.
 */
export interface TrafficModel {
  gearDown: TrafficModelPiece[];
  gearUp: TrafficModelPiece[];
  /** Its paint; null for the shape alone. */
  texture: AircraftModelTexture | null;
  /** The longest side of the box around it, for telling when it is too small to draw. */
  sizeM: Meters;
}

/** An aircraft seen online, as a model is looked up for it: its type and its airline, if any. */
export type WantedModel = readonly [type: string, airline: string | null];

/** What the window asks a model by: the package id, and whether it comes painted. */
export const trafficModelKey = (id: string, painted: boolean): string =>
  `${id}${painted ? '' : PLAIN_SUFFIX}`;

const PLAIN_SUFFIX = '|plain';

export function parseTrafficModelKey(key: string): { id: string; painted: boolean } {
  return key.endsWith(PLAIN_SUFFIX)
    ? { id: key.slice(0, -PLAIN_SUFFIX.length), painted: false }
    : { id: key, painted: true };
}
