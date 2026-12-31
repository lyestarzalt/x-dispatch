/**
 * Some objects add parts only when seen from close by: a jet bridge keeps its tunnel and cabin
 * for under 500 m. The map shows such a part the way X-Plane does, when the camera is near
 * enough to one of the places the object stands at, and leaves it out of the whole-airport
 * view, where it would be half the triangles drawn.
 */
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters, TrueDegrees } from '@/types/units';

/**
 * The map looks through a longer lens than the sim (37 degrees top to bottom against some 80
 * across), so a thing is as large on the map from two and a half times as far.
 */
export const DETAIL_REACH = 2.5;

/** A point in a scene's metres: x east, y up, z south. */
export interface ScenePoint {
  x: Meters;
  y: Meters;
  z: Meters;
}

/**
 * How far the map's camera is from the point in the middle of the view, in screen pixels at
 * that point: the map's height on screen against its field of view, top to bottom.
 */
export function cameraDistancePx(viewHeightPx: number, fieldOfView: Degrees): number {
  return viewHeightPx / 2 / Math.tan(toRadians(fieldOfView) / 2);
}

/**
 * Where the map's camera is in a scene's metres. `lookingAt` is the ground point in the middle
 * of the view and `distanceM` how far the camera is from it; the camera stands back from that
 * point against its bearing, and above it by its pitch (0 looks straight down).
 */
export function cameraInScene(
  lookingAt: { x: Meters; z: Meters },
  distanceM: Meters,
  bearing: TrueDegrees,
  pitch: Degrees
): ScenePoint {
  const back = distanceM * Math.sin(toRadians(pitch));
  const course = toRadians(bearing);
  return {
    x: lookingAt.x - back * Math.sin(course),
    y: distanceM * Math.cos(toRadians(pitch)),
    z: lookingAt.z + back * Math.cos(course),
  };
}

/**
 * How far the camera is from the nearest of an object's places (`SceneObject.places`, four
 * numbers each); Infinity for an object placed nowhere.
 */
export function nearestPlaceM(places: ArrayLike<number>, camera: ScenePoint): Meters {
  let nearest = Infinity;
  for (let i = 0; i + 3 < places.length; i += 4) {
    const gap = Math.hypot(
      (places[i] ?? 0) - camera.x,
      (places[i + 1] ?? 0) - camera.y,
      (places[i + 2] ?? 0) - camera.z
    );
    if (gap < nearest) nearest = gap;
  }
  return nearest;
}

/** Whether detail X-Plane draws within `withinM` shows on the map from `nearestM` away. */
export function detailShown(withinM: Meters, nearestM: Meters): boolean {
  return nearestM < withinM * DETAIL_REACH;
}
