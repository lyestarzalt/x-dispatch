import { describe, expect, it } from 'vitest';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import { paintFits, paintedTextures } from './liveryPaint';

function png(colourType: number): AircraftModelTexture {
  const data = new Uint8Array(26);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  data[25] = colourType;
  return { format: 'png', data };
}

describe('paintFits', () => {
  const textures = { 'objects/fuselage': png(6), 'objects/fuselage_NML': png(2) };

  it('lays paint over the model when the surfaces stay the same', () => {
    expect(paintFits(textures, { reload: false, textures: { 'objects/fuselage': png(2) } })).toBe(
      true
    );
  });

  it('reads the model again for a normal map that turns grey-scale, or a livery with objects', () => {
    expect(
      paintFits(textures, { reload: false, textures: { 'objects/fuselage_NML': png(0) } })
    ).toBe(false);
    expect(paintFits(textures, { reload: true })).toBe(false);
  });

  it('reads the model again for a texture it never found, which no surface of it carries', () => {
    // The new livery has its own night lighting; the model, read without it, has no lit surface.
    expect(
      paintFits(textures, { reload: false, textures: { 'objects/fuselage_LIT': png(6) } })
    ).toBe(false);
  });
});

describe('paintedTextures', () => {
  it("shows the paint's copy where it has one and the model's own elsewhere", () => {
    const own = { a: png(2), b: png(6) };
    const paint = { a: png(6) };
    expect(paintedTextures(own, paint)('a')).toBe(paint.a);
    expect(paintedTextures(own, paint)('b')).toBe(own.b);
    expect(paintedTextures(own, null)('a')).toBe(own.a);
  });
});
