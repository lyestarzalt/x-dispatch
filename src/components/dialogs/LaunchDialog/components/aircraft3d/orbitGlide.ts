import type { Vector3 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees } from '@/types/units';

/**
 * The smallest slide of the picture in one frame that counts as the camera moving.
 *
 * After a turn by hand the orbit glides on, slowing by a twentieth a frame. The controls ask
 * for a new frame only once the camera has gone a fixed millimetre since the last one they
 * reported, so in the glide's tail no frame was asked for and the glide stood still until
 * something else drew one. The preview's own settling was such a thing: it drew the full
 * picture, the glide crept on in it, the controls reported the move, the preview dropped back
 * to plain frames, and settled again a fifth of a second later. The hall flickered between
 * blurry and sharp for seconds after the mouse had let go.
 *
 * So the preview keeps drawing while the glide slides the picture by at least this much, and
 * a slide below it is not taken for a move. What is left of the glide then adds up to under
 * a pixel (a twentieth of a pixel, twenty times over).
 */
export const GLIDE_SEEN_PX = 0.05;

/**
 * How many pixels one camera step slides the picture, at most: the step seen from the point
 * the camera turns round, over the angle one pixel covers. A step towards the point is
 * counted the same way, which overstates it, so a zoom is never taken for a glide's tail.
 */
export function orbitStepPx(
  from: Vector3,
  to: Vector3,
  target: Vector3,
  lens: Degrees,
  heightPx: number
): number {
  const radius = Math.max(1e-6, to.distanceTo(target));
  const pixelAngle = toRadians(lens) / Math.max(1, heightPx);
  return from.distanceTo(to) / radius / pixelAngle;
}

/** The step slid the picture by enough to be seen (see `GLIDE_SEEN_PX`). */
export function stepIsSeen(stepPx: number): boolean {
  return stepPx >= GLIDE_SEEN_PX;
}
