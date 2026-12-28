/**
 * What the map needs to know of an aircraft seen online to draw its model: whether its
 * landing gear is down, and which aircraft are drawn when there are too many.
 */
import { distanceNm } from '@/lib/utils/geomath';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Knots, NauticalMiles } from '@/types/units';

/**
 * From this zoom the models take over from the flat icons: an airliner is a dozen pixels long
 * here and grows from there, where the icon stays one size and covers its neighbours.
 */
export const TRAFFIC_3D_MIN_ZOOM = 14.5;
/** The most aircraft drawn as models at once, and so the most draw calls a frame. */
export const TRAFFIC_3D_MAX_AIRCRAFT = 150;

/** How far from the open airport aircraft are drawn as models: the apron out to a long final. */
export const TRAFFIC_3D_AIRPORT_RADIUS_NM: NauticalMiles = 12;

/**
 * The ground speed under which an aircraft in the air is drawn with its gear down. Neither
 * network says where the gear is, nor how high above the ground an aircraft flies; airliners
 * are under this speed only on approach and just after takeoff.
 */
export const GEAR_DOWN_BELOW_KT: Knots = 200;

/** Gear down on the ground and when slow, up otherwise. */
export function gearIsDown(aircraft: { onGround: boolean; groundspeedKts: Knots }): boolean {
  return aircraft.onGround || aircraft.groundspeedKts < GEAR_DOWN_BELOW_KT;
}

/** The `max` aircraft closest to a point, when there are more than that. */
export function nearestAircraft<T extends { latitude: Degrees; longitude: Degrees }>(
  aircraft: readonly T[],
  centre: { latitude: Degrees; longitude: Degrees },
  max: number
): T[] {
  if (aircraft.length <= max) return [...aircraft];
  // Close enough to compare on a flat sheet: these are the aircraft of one map view.
  const shrink = Math.cos(toRadians(centre.latitude));
  const far = (a: T): number =>
    (a.latitude - centre.latitude) ** 2 + ((a.longitude - centre.longitude) * shrink) ** 2;
  return [...aircraft].sort((a, b) => far(a) - far(b)).slice(0, max);
}

interface Placed {
  id: number;
  latitude: Degrees;
  longitude: Degrees;
}

/**
 * The aircraft drawn as models: with an airport open, those at it and close by, the nearest
 * first when there are too many; and, wherever they are, the ones in `keepIds` (the pilot
 * selected on the map, the one being viewed up close).
 */
export function aircraftToModel<T extends Placed>(
  aircraft: readonly T[],
  airport: { latitude: Degrees; longitude: Degrees } | null,
  keepIds: readonly (number | null)[]
): T[] {
  const near = airport
    ? nearestAircraft(
        aircraft.filter(
          (a) =>
            distanceNm(airport.latitude, airport.longitude, a.latitude, a.longitude) <=
            TRAFFIC_3D_AIRPORT_RADIUS_NM
        ),
        airport,
        TRAFFIC_3D_MAX_AIRCRAFT
      )
    : [];
  const kept = aircraft.filter((a) => keepIds.includes(a.id) && !near.includes(a));
  return [...near, ...kept];
}
