import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import type { Meters } from '@/types/units';

/** Ground covered by one repeat of the floor scan (shot at 2 m, laid larger so the repeat does not show). */
export const FLOOR_TILE_M: Meters = 5;
/** The concrete scan is brown with dust; regraded to a neutral grey. */
export const CONCRETE_GRADE = 'grayscale(0.85) brightness(1.25) contrast(0.9)';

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
