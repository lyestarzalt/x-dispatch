/** Pixels drawn per frame at most (measured: 1.7 million holds 60 fps, 2.4 million does not). */
export const PIXEL_BUDGET = 1_700_000;
const MAX_PIXEL_RATIO = 1.5;
/** Beyond two pixels per CSS pixel the eye gains nothing. */
const MAX_PIXEL_RATIO_HIGH_DETAIL = 2;

/** A saved picture is this many pixels on its long side: 4K. */
const PICTURE_LONG_SIDE_PX = 3840;
/** A small preview is not blown up past this: the textures have no more to give. */
const MAX_PICTURE_RATIO = 4;

/** The pixel ratio a saved picture is drawn at, whatever the preview's own. */
export function pictureRatioFor(widthPx: number, heightPx: number): number {
  const longSide = Math.max(1, widthPx, heightPx);
  return Math.max(1, Math.min(MAX_PICTURE_RATIO, PICTURE_LONG_SIDE_PX / longSide));
}

/**
 * Frame time follows the number of pixels drawn, so a large preview on a dense screen is drawn at
 * a lower pixel ratio: never more than `PIXEL_BUDGET` pixels, and never below one per CSS pixel.
 * In high detail the budget is lifted and the preview is drawn at the screen's own ratio.
 */
export function pixelRatioFor(
  widthPx: number,
  heightPx: number,
  screenRatio: number,
  highDetail = false
): number {
  if (highDetail) return Math.max(1, Math.min(MAX_PIXEL_RATIO_HIGH_DETAIL, screenRatio));
  const fits = Math.sqrt(PIXEL_BUDGET / Math.max(1, widthPx * heightPx));
  return Math.max(1, Math.min(MAX_PIXEL_RATIO, screenRatio, fits));
}
