import { Matrix4, type PerspectiveCamera } from 'three';
import type { Meters } from '@/types/units';

/**
 * Half the opening of the lens the still picture is taken through: an 85 mm portrait lens wide
 * open at f/1.4. At the distance a whole airliner is framed from it softens the far wall by a
 * pixel or two; close to a small aircraft it throws the hangar well out of focus.
 */
export const LENS_RADIUS: Meters = 0.03;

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
