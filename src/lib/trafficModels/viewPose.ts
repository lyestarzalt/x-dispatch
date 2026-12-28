/**
 * Where the map's camera goes to look at an aircraft from the side. The map's camera always
 * looks at a point on the ground, so for an aircraft in the air it is aimed at the ground
 * beyond it and pulled back far enough for the aircraft to sit in the middle of the view.
 */
import { destinationPoint } from '@/lib/utils/geomath';
import { EARTH_RADIUS_M, toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters, TrueDegrees } from '@/types/units';

export interface AircraftViewPose {
  /** The ground point the camera looks at, `[longitude, latitude]`. */
  center: [number, number];
  zoom: number;
  bearing: TrueDegrees;
  pitch: Degrees;
}

/** MapLibre's world is 512 px across at zoom 0. */
const WORLD_PX = 512;

/**
 * The camera pose that puts an aircraft in the middle of the view.
 * `heightM` is the aircraft's height above the ground under it, `distanceM` how far the camera
 * stays from it, `bearing` the way the camera looks, `viewHeightPx` and `fieldOfView` the map's
 * height on screen and its vertical field of view.
 */
export function aircraftViewPose(
  aircraft: { latitude: Degrees; longitude: Degrees },
  heightM: Meters,
  distanceM: Meters,
  bearing: TrueDegrees,
  pitch: Degrees,
  viewHeightPx: number,
  fieldOfView: Degrees
): AircraftViewPose {
  const tilt = toRadians(pitch);
  // The line of sight comes down through the aircraft and meets the ground this far beyond it.
  const beyondM = Math.max(0, heightM) * Math.tan(tilt);
  const center =
    beyondM > 0
      ? destinationPoint(aircraft.latitude, aircraft.longitude, beyondM, bearing)
      : ([aircraft.longitude, aircraft.latitude] as [number, number]);
  // From the camera to that ground point: past the aircraft, then down the same line.
  const cameraToCenterM = distanceM + Math.max(0, heightM) / Math.cos(tilt);
  // The zoom at which the camera stands that far from the point it looks at.
  const cameraToCenterPx = viewHeightPx / 2 / Math.tan(toRadians(fieldOfView) / 2);
  const metresPerPixel = cameraToCenterM / cameraToCenterPx;
  const equatorM = 2 * Math.PI * EARTH_RADIUS_M;
  const zoom = Math.log2((equatorM * Math.cos(toRadians(center[1]))) / (WORLD_PX * metresPerPixel));
  return { center, zoom, bearing, pitch };
}
