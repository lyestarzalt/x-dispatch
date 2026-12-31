/**
 * The view from an airport's control tower: where the map's camera goes to stand in the cab
 * (apt.dat row 14 gives its place and its height above the ground), and how far the air lets
 * one see from there, from the airport's weather report.
 */
import type { IMetar } from 'metar-taf-parser';
import { DistanceUnit } from 'metar-taf-parser';
import { cameraDistancePx } from '@/lib/airportBuildings/detailReach';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { clamp } from '@/lib/utils/math';
import { METERS_PER_FOOT, METERS_PER_STATUTE_MILE } from '@/lib/utils/units/constants';
import type { Degrees, Feet, Meters, TrueDegrees } from '@/types/units';

/** MapLibre's world is 512 px across at zoom 0. */
const WORLD_PX = 512;
/**
 * Lower than this the camera is among the apron's equipment and sees a wall. Some airports
 * give a viewpoint of 0 ft, which X-Plane reads as "on the ground".
 */
export const TOWER_LOWEST_EYE_M: Meters = 12;
/** The tilt the view opens with: the far end of the airport and a band of sky above it. */
export const TOWER_PITCH: Degrees = 82;
/** Looking down at the apron under the tower, and up until the horizon is low in the view. */
export const TOWER_PITCH_RANGE: readonly [Degrees, Degrees] = [50, 87];
/** The wheel narrows the view as binoculars do, and opens it to take in the whole field. */
export const TOWER_FOV_RANGE: readonly [Degrees, Degrees] = [6, 60];

/** How high the eye is above the ground under the tower, from apt.dat's viewpoint height. */
export function towerEyeHeightM(viewpointFt: Feet): Meters {
  const metres = Number.isFinite(viewpointFt) ? viewpointFt * METERS_PER_FOOT : 0;
  return Math.max(metres, TOWER_LOWEST_EYE_M);
}

export interface TowerViewPose {
  /** The ground point the camera looks at, in world units. */
  center: { x: number; y: number };
  zoom: number;
  bearing: TrueDegrees;
  pitch: Degrees;
}

/**
 * The camera pose that puts the map's camera at the tower. The map's camera always looks at a
 * point on the ground, so it is aimed at the ground ahead, where the line of sight comes down,
 * and its zoom is the one that leaves it standing at the tower. `tower` is the tower's place in
 * world units (x east, y south) and `eyeHeight` the eye's height over the ground the camera
 * will look at, in world units too.
 */
export function towerViewPose(
  tower: { x: number; y: number },
  eyeHeight: number,
  bearing: TrueDegrees,
  pitch: Degrees,
  viewHeightPx: number,
  fieldOfView: Degrees
): TowerViewPose {
  const tilt = toRadians(clamp(pitch, 0, TOWER_PITCH_RANGE[1]));
  const course = toRadians(bearing);
  const along = eyeHeight * Math.tan(tilt);
  const away = eyeHeight / Math.cos(tilt);
  return {
    center: {
      x: tower.x + along * Math.sin(course),
      y: tower.y - along * Math.cos(course),
    },
    zoom: Math.log2(cameraDistancePx(viewHeightPx, fieldOfView) / (away * WORLD_PX)),
    bearing,
    pitch,
  };
}

/**
 * A report of 10 km or more (9999, CAVOK, 10SM) only says "further than the scale goes". The
 * air is drawn as on a clear day, when the far hills are still there.
 */
export const CLEAR_AIR_VISIBILITY_M: Meters = 40_000;
/** From this on a report means "at least": 9999 m, and 6 statute miles with a plus sign. */
const REPORT_SCALE_END_M: Meters = 9_900;

/** How far one can see at the airport, from its weather report; clear air without one. */
export function reportedVisibilityM(metar: IMetar | null | undefined): Meters {
  const reported = metar?.visibility;
  if (!metar || metar.cavok || !reported) return CLEAR_AIR_VISIBILITY_M;
  const metres =
    reported.unit === DistanceUnit.StatuteMiles
      ? reported.value * METERS_PER_STATUTE_MILE
      : reported.unit === DistanceUnit.Meters
        ? reported.value
        : NaN;
  if (!Number.isFinite(metres) || metres <= 0) return CLEAR_AIR_VISIBILITY_M;
  return metres >= REPORT_SCALE_END_M ? CLEAR_AIR_VISIBILITY_M : metres;
}

/**
 * How fast the air takes a thing's contrast away, per metre: Koschmieder's relation, by which
 * a dark object against the horizon is down to 2% of its contrast at the reported visibility.
 */
export function airExtinctionPerM(visibilityM: Meters): number {
  return 3.912 / Math.max(visibilityM, 1);
}

/** The share of a thing's own look that is left after `distanceM` of air. */
export function seenThroughAir(distanceM: Meters, visibilityM: Meters): number {
  return Math.exp(-airExtinctionPerM(visibilityM) * Math.max(distanceM, 0));
}

/** The haze's colour by day and after dark (`night` 0 to 1), as red, green and blue from 0 to 1. */
export function airColour(night: number): [number, number, number] {
  const share = clamp(night, 0, 1);
  const day = [0.8, 0.83, 0.86] as const;
  // Fog over a lit airport is never black: it carries the apron's own light.
  const dark = [0.045, 0.05, 0.065] as const;
  return [0, 1, 2].map((i) => day[i]! + (dark[i]! - day[i]!) * share) as [number, number, number];
}
