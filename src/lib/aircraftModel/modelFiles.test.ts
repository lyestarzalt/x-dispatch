import { describe, expect, it } from 'vitest';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import { isGreyScalePng } from './liveryPaint';
import { loadSurface } from './modelFiles';

/** The first 26 bytes of a PNG: signature, then the header chunk up to its colour type. */
function png(colourType: number): AircraftModelTexture {
  const data = new Uint8Array(26);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  data[25] = colourType;
  return { format: 'png', data };
}

describe('a grey-scale normal map', () => {
  // Laminar's King Air C90B cabin: `C90B_cabin_NML.png` is colour type 0 under NORMAL_METALNESS.
  const surface = {
    texture: 'C90B_cabin.png',
    normal: 'C90B_cabin_NML.png',
    gloss: { file: 'C90B_cabin_NML.png', channel: 'a' as const },
    metalness: { file: 'C90B_cabin_NML.png', channel: 'b' as const },
  };
  const load = async (_dir: string, name: string | null) => name?.replace(/\.png$/, '') ?? null;

  it('is told from a colour one by its header', () => {
    expect(isGreyScalePng(png(0))).toBe(true);
    expect(isGreyScalePng(png(2))).toBe(false);
    expect(isGreyScalePng(png(6))).toBe(false);
    expect(isGreyScalePng({ format: 'dds', data: new Uint8Array(26) })).toBe(false);
    expect(isGreyScalePng(undefined)).toBe(false);
  });

  it('gives gloss alone: no normals, no metalness', async () => {
    const textures = { C90B_cabin: png(6), C90B_cabin_NML: png(0) };
    expect(await loadSurface(surface, '', load, textures)).toEqual({
      texture: 'C90B_cabin',
      normalMap: null,
      gloss: { texture: 'C90B_cabin_NML', channel: 'r' },
      metalness: null,
    });
  });

  it('leaves a colour normal map as the object states it', async () => {
    const textures = { C90B_cabin: png(6), C90B_cabin_NML: png(6) };
    expect(await loadSurface(surface, '', load, textures)).toEqual({
      texture: 'C90B_cabin',
      normalMap: 'C90B_cabin_NML',
      gloss: { texture: 'C90B_cabin_NML', channel: 'a' },
      metalness: { texture: 'C90B_cabin_NML', channel: 'b' },
    });
  });
});
