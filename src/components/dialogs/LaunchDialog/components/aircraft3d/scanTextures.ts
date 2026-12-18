import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import type { Meters } from '@/types/units';

/** Ground covered by one repeat of the floor scan (shot at 2 m, laid larger so the repeat does not show). */
export const FLOOR_TILE_M: Meters = 5;
/**
 * The concrete scan is brown with dust and far too dark: as shot it gives back a thirtieth of
 * the light on it, which is asphalt. Regraded to a neutral grey that, under the floor's tint,
 * gives back a quarter (worn concrete gives back 0.2 to 0.3), so the floor is lit by the hall as
 * its walls are and lights the aircraft's belly in turn.
 */
export const CONCRETE_GRADE = 'grayscale(0.85) brightness(3.6) contrast(0.9)';

/** Keeps a scan's streaks, rivets and joints and regrades its colour (a CSS filter). */
export function regraded(source: Texture, grade: string): CanvasTexture {
  const image = source.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (context) {
    context.filter = grade;
    context.drawImage(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A copy of a scan that repeats across a surface. */
export function tiled(texture: Texture, repeatX: number, repeatY: number, srgb: boolean): Texture {
  const copy = texture.clone();
  copy.wrapS = copy.wrapT = RepeatWrapping;
  copy.repeat.set(repeatX, repeatY);
  copy.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  copy.anisotropy = 16;
  copy.needsUpdate = true;
  return copy;
}
