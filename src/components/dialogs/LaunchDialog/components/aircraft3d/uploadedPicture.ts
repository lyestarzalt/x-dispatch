import type { Texture } from 'three';

/** A decoded picture as a texture holds it: an `ImageBitmap`, or what stands in for one. */
export interface DecodedPicture {
  width: number;
  height: number;
  close: () => void;
}

const freed = new WeakSet<Texture>();

/** Whether a picture can still be closed: false for the size left where a freed one was. */
export function isDecodedPicture(image: unknown): image is DecodedPicture {
  return typeof (image as Partial<DecodedPicture> | null)?.close === 'function';
}

/**
 * Leaves a texture with its picture's size alone: what reads a texture's width and height goes
 * on reading them, and the picture itself is closed.
 */
export function freePicture(texture: Texture): void {
  const picture: unknown = texture.image;
  if (!isDecodedPicture(picture)) return;
  texture.image = { width: picture.width, height: picture.height };
  picture.close();
  freed.add(texture);
}

/**
 * Frees a texture's decoded picture once the graphics card has its copy. A decoded 2048 pixel
 * picture is 16 MB of memory that nothing reads again while one renderer draws the texture; an
 * aircraft with its cockpit holds dozens. Only for a texture one renderer draws for as long as
 * it lives: a second renderer, or the same one after it lost its graphics context, would find
 * no picture to send (see `BuiltAircraft.pictures`).
 */
export function freeOnceUploaded(texture: Texture): void {
  texture.onUpdate = () => {
    texture.onUpdate = null;
    freePicture(texture);
  };
}

/** Whether the texture's decoded picture was freed, and only the graphics card has it now. */
export function pictureFreed(texture: Texture): boolean {
  return freed.has(texture);
}

/** A picture decoded again for a freed texture: no longer freed until `freePicture` is called. */
export function givePicture(texture: Texture, picture: DecodedPicture): void {
  // Set without marking the texture changed: the graphics card has this picture already.
  texture.image = picture;
  freed.delete(texture);
}
