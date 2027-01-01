import { describe, expect, it } from 'vitest';
import { ddsFixture as dds } from '@/lib/aircraftModel/ddsFixture';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import { fitTextures } from './textureBudget';

const png = (bytes: number): AircraftModelTexture => ({
  format: 'png',
  data: new Uint8Array(bytes),
});
const total = (textures: Record<string, AircraftModelTexture>) =>
  Object.values(textures).reduce((sum, texture) => sum + texture.data.byteLength, 0);
const width = (texture: AircraftModelTexture | undefined) =>
  texture ? new DataView(texture.data.buffer, texture.data.byteOffset).getUint32(16, true) : null;

describe('fitTextures', () => {
  it('leaves a scene within the budget as it is', () => {
    const wall = { format: 'dds' as const, data: dds(64, 64, 'DXT5', 16) };
    const textures = { wall, sign: png(500) };
    expect(fitTextures(textures, 1_000_000)).toEqual({ smaller: 0, dropped: 0 });
    expect(textures.wall).toBe(wall);
    expect(Object.keys(textures)).toEqual(['wall', 'sign']);
  });

  it('halves the largest texture that has smaller copies until the scene fits', () => {
    const textures: Record<string, AircraftModelTexture> = {
      big: { format: 'dds', data: dds(256, 256, 'DXT5', 16) },
      small: { format: 'dds', data: dds(32, 32, 'DXT5', 16) },
    };
    const before = total(textures);
    const cut = fitTextures(textures, before / 2);
    expect(cut.dropped).toBe(0);
    expect(cut.smaller).toBeGreaterThan(0);
    expect(total(textures)).toBeLessThanOrEqual(before / 2);
    expect(width(textures.big)).toBeLessThan(256);
    expect(width(textures.small)).toBe(32);
  });

  // X-DISPATCH-C6, CC, CB: an add-on airport's pictures came to 2.86 GB. A PNG, or a DDS saved
  // without smaller copies, cannot be made smaller here, so the largest of those go.
  it('drops the largest texture that cannot be made smaller', () => {
    const textures: Record<string, AircraftModelTexture> = {
      huge: png(9000),
      wall: png(600),
      roof: png(300),
    };
    expect(fitTextures(textures, 1000)).toEqual({ smaller: 0, dropped: 1 });
    expect(Object.keys(textures)).toEqual(['wall', 'roof']);
  });
});
