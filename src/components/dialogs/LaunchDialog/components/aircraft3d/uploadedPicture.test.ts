import { Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { freeOnceUploaded, pictureFreed } from './uploadedPicture';

describe('freeOnceUploaded', () => {
  const decoded = () => ({ width: 2048, height: 1024, close: vi.fn() });

  it('keeps the picture until the graphics card has it', () => {
    const picture = decoded();
    const texture = new Texture(picture);
    freeOnceUploaded(texture);
    expect(picture.close).not.toHaveBeenCalled();
    expect(pictureFreed(texture)).toBe(false);
    expect(texture.image).toBe(picture);
  });

  it('frees it once sent, and leaves its size behind', () => {
    const picture = decoded();
    const texture = new Texture(picture);
    freeOnceUploaded(texture);
    // What the renderer calls after it has sent a texture.
    texture.onUpdate?.(texture);
    expect(picture.close).toHaveBeenCalledTimes(1);
    expect(pictureFreed(texture)).toBe(true);
    expect(texture.image).toEqual({ width: 2048, height: 1024 });
  });

  it('frees it once only, however often the texture is sent', () => {
    const picture = decoded();
    const texture = new Texture(picture);
    freeOnceUploaded(texture);
    const sent = texture.onUpdate;
    sent?.(texture);
    expect(texture.onUpdate).toBeNull();
    sent?.(texture);
    expect(picture.close).toHaveBeenCalledTimes(1);
  });
});
