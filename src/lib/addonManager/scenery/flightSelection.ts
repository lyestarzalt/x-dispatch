/**
 * The scenery a flight needs: packs on the tiles the route crosses and at the airports it
 * uses stay on, packs for other parts of the world go off. X-Plane loads faster with less
 * to read, and nothing along the way is lost.
 */
import { type LatLon, greatCircleNm, greatCirclePoints } from '@/lib/flightplan/builder/geometry';
import { isValidCoordinate } from '@/lib/utils/geomath';
import type { SceneryEntry } from '../core/types';
import type { AddonSetup } from '../profiles/types';
import { packTiles, tileAt, tileNeighbourhood } from './tiles';

/** Distance between samples along a leg: well under one tile at any latitude. */
const SAMPLE_SPACING_NM = 15;

/**
 * Every tile within one tile of the path through `points`, so scenery just off the route
 * (the next valley, the city beside the airport) is kept.
 */
export function tilesAlongRoute(points: LatLon[]): Set<string> {
  const tiles = new Set<string>();
  const add = (point: LatLon) => {
    for (const tile of tileNeighbourhood(tileAt(point.latitude, point.longitude))) tiles.add(tile);
  };
  points.forEach((point, index) => {
    add(point);
    const next = points[index + 1];
    if (!next) return;
    const count = Math.ceil(greatCircleNm(point, next) / SAMPLE_SPACING_NM) + 1;
    for (const sample of greatCirclePoints(point, next, count)) add(sample);
  });
  return tiles;
}

export interface FlightSelection {
  /** Packs to switch on: needed for the flight and off now. */
  enable: string[];
  /** Packs to switch off: elsewhere in the world and on now. */
  disable: string[];
  /** Packs the flight needs, whatever their state now. */
  needed: number;
}

/**
 * Which packs to switch for a flight over `tiles` using `airports` (ICAO codes). A pack with
 * no tiles of its own (a library, a plugin pack, Global Airports) is never touched: nothing
 * says where it is used.
 */
export function selectForFlight(
  entries: SceneryEntry[],
  tiles: Set<string>,
  airports: string[]
): FlightSelection {
  const wantedAirports = new Set(airports.map((icao) => icao.toUpperCase()));
  const selection: FlightSelection = { enable: [], disable: [], needed: 0 };
  for (const entry of entries) {
    if (entry.isGlobalAirports) continue;
    const own = packTiles(entry);
    if (own.length === 0) continue;
    const needed =
      own.some((tile) => tiles.has(tile)) ||
      (entry.classification.airportIcaos ?? []).some((icao) => wantedAirports.has(icao));
    if (needed) {
      selection.needed++;
      if (!entry.enabled) selection.enable.push(entry.folderName);
    } else if (entry.enabled) {
      selection.disable.push(entry.folderName);
    }
  }
  return selection;
}

/**
 * The packs that are off once `selection` is applied to `entries`: the list a one-off setup
 * hands to the profile manager.
 */
export function sceneryOffAfter(entries: SceneryEntry[], selection: FlightSelection): string[] {
  const enable = new Set(selection.enable);
  const disable = new Set(selection.disable);
  return entries
    .filter((entry) =>
      entry.enabled ? disable.has(entry.folderName) : !enable.has(entry.folderName)
    )
    .map((entry) => entry.folderName);
}

/** The part of a loaded plan the scenery choice reads. */
export interface FlightFootprintInput {
  departure: { icao: string };
  arrival: { icao: string };
  alternate?: { icao: string; latitude?: number; longitude?: number } | null;
  waypoints: LatLon[];
}

export interface FlightScenery {
  selection: FlightSelection;
  /** The setup that leaves on only what the flight needs; other add-ons untouched. */
  setup: AddonSetup;
}

/**
 * Which scenery packs a plan needs, and the setup that switches the rest off. Null when the
 * plan has no placed point, since nothing then says where the flight goes.
 */
export function flightScenery(
  entries: SceneryEntry[],
  plan: FlightFootprintInput | null
): FlightScenery | null {
  if (!plan) return null;
  const alternate = plan.alternate;
  const points = [
    ...plan.waypoints,
    ...(alternate?.latitude !== undefined && alternate.longitude !== undefined
      ? [{ latitude: alternate.latitude, longitude: alternate.longitude }]
      : []),
  ].filter((point) => isValidCoordinate(point.latitude, point.longitude));
  if (points.length === 0) return null;
  const airports = [plan.departure.icao, plan.arrival.icao, plan.alternate?.icao ?? ''].filter(
    Boolean
  );
  return sceneryFor(entries, tilesAlongRoute(points), airports);
}

/**
 * The switches and the setup that leave on only the scenery of `tiles` and `airports`:
 * for a flight, or for tiles picked on the coverage map.
 */
export function sceneryFor(
  entries: SceneryEntry[],
  tiles: Set<string>,
  airports: string[] = []
): FlightScenery {
  const selection = selectForFlight(entries, tiles, airports);
  return {
    selection,
    setup: {
      scenery: sceneryOffAfter(entries, selection),
      plugins: null,
      scripts: null,
      aircraft: null,
    },
  };
}
