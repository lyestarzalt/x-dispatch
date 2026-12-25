import { Matrix4, type PerspectiveCamera, Vector3 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters } from '@/types/units';

/** The picture's height on the sensor of the camera the still is taken with (35 mm film). */
const SENSOR_HEIGHT: Meters = 0.024;
/** The lens is wide open at f/1.4. */
const F_NUMBER = 1.4;

/**
 * Half the opening of the lens that gives this field of view, wide open: its focal length over
 * twice the f-number. A narrow lens is a long one with a wide opening (85 mm, 16 degrees: 30 mm),
 * a wide lens a short one with a small opening (24 mm, 53 degrees: 9 mm), which is why the same
 * f-number blurs far less through a wide lens.
 */
export function lensRadius(fieldOfView: Degrees): Meters {
  const focalLength: Meters = SENSOR_HEIGHT / 2 / Math.tan(toRadians(fieldOfView) / 2);
  return focalLength / (2 * F_NUMBER);
}

/**
 * How wide, in pixels of a picture `heightPx` tall, a point `ahead` of the camera is spread by
 * a lens of this `radius` focused at `focus`: nothing at the focus, more the nearer or farther.
 * `ahead` may be `Infinity`.
 */
export function blurWidthPx(
  radius: Meters,
  focus: Meters,
  ahead: Meters,
  fieldOfView: Degrees,
  heightPx: number
): number {
  const pxPerRadian = heightPx / 2 / Math.tan(toRadians(fieldOfView) / 2);
  return 2 * radius * Math.abs(1 / ahead - 1 / focus) * pxPerRadian;
}

const shift = new Matrix4();

/**
 * Looks through one point of a lens instead of its middle: the eye moves `x` right and `y` up
 * within the lens, and whatever lies `focus` ahead stays exactly where it was in the picture.
 * Averaging frames taken through points all over the lens blurs everything nearer or farther,
 * as a real lens does. Done in the projection, so the camera itself does not move; undone by the
 * camera's next `updateProjectionMatrix`.
 */
export function throughLens(camera: PerspectiveCamera, x: Meters, y: Meters, focus: Meters): void {
  // In view space the camera looks along negative z, so a point `focus` ahead has z = -focus.
  shift.set(1, 0, -x / focus, -x, 0, 1, -y / focus, -y, 0, 0, 1, 0, 0, 0, 0, 1);
  camera.projectionMatrix.multiply(shift);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

const subject = new Vector3();

/**
 * How far ahead the lens focuses: on the point the camera turns about, `targetY` up the aircraft
 * where it stands, `standZ` along the floor (in the hall's middle, or out on the ramp).
 */
export function focusDistance(camera: Vector3, targetY: Meters, standZ: Meters): Meters {
  return camera.distanceTo(subject.set(0, targetY, standZ));
}
