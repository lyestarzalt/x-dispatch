/**
 * Where the map's camera goes to look at an aircraft from `distance` away. The map's camera
 * always looks at a point on the ground, so for an aircraft in the air it is aimed at the
 * ground beyond it, along the line of sight through the aircraft, and pulled back until it
 * stands the wanted distance short of the aircraft.
 *
 * Worked in the map's own flat world (x east, y south, z up, all in the same unit, the world
 * one unit across), not on the sphere: at cruise altitude the ground point is 20 km off, and
 * the half per cent between the two there puts the aircraft out of the middle of the view.
 */
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, TrueDegrees } from '@/types/units';

/** MapLibre's world is 512 px across at zoom 0. */
const WORLD_PX = 512;
/**
 * The map draws nothing nearer than about 1.4% of the way from the camera to the point it
 * looks at. The aircraft is kept at least this share of that way from the camera.
 */
const NEAREST_SHARE = 0.025;

export interface AircraftViewPose {
  /** The ground point the camera looks at, in world units. */
  center: { x: number; y: number };
  zoom: number;
  bearing: TrueDegrees;
  pitch: Degrees;
}

/**
 * The camera pose that puts an aircraft in the middle of the view. `aircraft` is its place in
 * world units, `height` how far it is above the ground the camera will look at and `distance`
 * how far the camera stays from it, both in world units too. `viewHeightPx` and `fieldOfView`
 * are the map's height on screen and its vertical field of view.
 */
export function aircraftViewPose(
  aircraft: { x: number; y: number },
  height: number,
  distance: number,
  bearing: TrueDegrees,
  pitch: Degrees,
  viewHeightPx: number,
  fieldOfView: Degrees
): AircraftViewPose {
  const tilt = toRadians(pitch);
  const course = toRadians(bearing);
  // From the aircraft on down the line of sight to the ground.
  const beyond = Math.max(0, height) / Math.cos(tilt);
  const along = beyond * Math.sin(tilt);
  const kept = Math.max(distance, (NEAREST_SHARE / (1 - NEAREST_SHARE)) * beyond);
  const cameraToCenterPx = viewHeightPx / 2 / Math.tan(toRadians(fieldOfView) / 2);
  return {
    center: {
      x: aircraft.x + along * Math.sin(course),
      y: aircraft.y - along * Math.cos(course),
    },
    zoom: Math.log2(cameraToCenterPx / ((kept + beyond) * WORLD_PX)),
    bearing,
    pitch,
  };
}
