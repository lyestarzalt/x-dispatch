/**
 * Which points on the ground a scene's buildings hide from the camera. The map's own symbols
 * (stand markers) are drawn flat over everything, so one behind a terminal showed through it.
 * The scene is drawn once more into a small picture of depths, and each point is looked up in
 * it: a point with a building nearer the camera on its line of sight is covered.
 */
import type { Meters } from '@/types/units';
import type { ScenePoint } from './detailReach';

/** The depth picture is this many times smaller than the map, each way. */
export const COVER_SCALE = 4;
/**
 * A building must be this much nearer the camera than the point to cover it: a marker at the
 * foot of a wall, or just under an eave, is not hidden by the wall it stands against.
 */
export const COVER_MARGIN_M: Meters = 3;

/** A depth as three.js packs it into a pixel's four bytes (`packDepthToRGBA`), 0 near to 1 far. */
export function unpackDepth(r: number, g: number, b: number, a: number): number {
  const downscale = 255 / 256;
  return (
    (r / 255) * downscale +
    ((g / 255) * downscale) / 256 +
    ((b / 255) * downscale) / 65536 +
    a / 255 / 16777216
  );
}

/**
 * A point of the scene on screen: x and y from -1 to 1 and its depth from 0 to 1, by a
 * column-major matrix from the scene's metres to clip space. Null behind the camera.
 */
export function onScreen(
  matrix: ArrayLike<number>,
  point: ScenePoint
): { x: number; y: number; depth: number } | null {
  const m = (i: number): number => matrix[i] ?? 0;
  const { x, y, z } = point;
  const w = m(3) * x + m(7) * y + m(11) * z + m(15);
  if (!(w > 0)) return null;
  return {
    x: (m(0) * x + m(4) * y + m(8) * z + m(12)) / w,
    y: (m(1) * x + m(5) * y + m(9) * z + m(13)) / w,
    depth: ((m(2) * x + m(6) * y + m(10) * z + m(14)) / w) * 0.5 + 0.5,
  };
}

/** A picture of the scene's depths: four bytes a pixel, rows from the bottom up. */
export interface DepthPicture {
  pixels: Uint8Array;
  width: number;
  height: number;
}

/**
 * The ids of the points a building hides. `eye` is where the camera is, in the scene's
 * metres as the points are. A point off the screen or behind the camera is not covered.
 */
export function coveredPoints(
  points: readonly (ScenePoint & { id: number })[],
  picture: DepthPicture,
  matrix: ArrayLike<number>,
  eye: ScenePoint
): number[] {
  const covered: number[] = [];
  for (const point of points) {
    const seen = onScreen(matrix, point);
    if (!seen || Math.abs(seen.x) >= 1 || Math.abs(seen.y) >= 1) continue;
    // What must be beaten: the point moved the margin towards the camera.
    const away = Math.hypot(eye.x - point.x, eye.y - point.y, eye.z - point.z);
    if (!(away > COVER_MARGIN_M)) continue;
    const share = COVER_MARGIN_M / away;
    const nearer = onScreen(matrix, {
      x: point.x + (eye.x - point.x) * share,
      y: point.y + (eye.y - point.y) * share,
      z: point.z + (eye.z - point.z) * share,
    });
    if (!nearer) continue;
    const column = Math.min(picture.width - 1, Math.floor((seen.x * 0.5 + 0.5) * picture.width));
    const row = Math.min(picture.height - 1, Math.floor((seen.y * 0.5 + 0.5) * picture.height));
    const at = (row * picture.width + column) * 4;
    const depth = unpackDepth(
      picture.pixels[at] ?? 255,
      picture.pixels[at + 1] ?? 255,
      picture.pixels[at + 2] ?? 255,
      picture.pixels[at + 3] ?? 255
    );
    if (depth < nearer.depth) covered.push(point.id);
  }
  return covered;
}
