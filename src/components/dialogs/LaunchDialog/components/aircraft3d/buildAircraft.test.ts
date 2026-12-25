import { type CompressedTexture, Mesh, type MeshPhysicalMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ddsFixture } from '@/lib/aircraftModel/ddsFixture';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import { buildAircraft, decodeTexture, pngSize } from './buildAircraft';

/** The first 24 bytes of a PNG of this size: signature, then the IHDR chunk's start. */
function pngHeader(width: number, height: number): Uint8Array {
  const data = new Uint8Array(24);
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(data.buffer).setUint32(16, width);
  new DataView(data.buffer).setUint32(20, height);
  return data;
}

describe('pngSize', () => {
  it("reads a PNG's size from its header", () => {
    expect(pngSize(pngHeader(4096, 2048))).toEqual({ width: 4096, height: 2048 });
  });

  it('reads it from a view into a larger buffer', () => {
    const whole = new Uint8Array(40);
    whole.set(pngHeader(512, 256), 16);
    expect(pngSize(whole.subarray(16))).toEqual({ width: 512, height: 256 });
  });

  it('gives nothing for what is not a PNG', () => {
    expect(pngSize(new Uint8Array(24))).toBeNull();
    expect(pngSize(pngHeader(64, 64).subarray(0, 20))).toBeNull();
  });
});

describe('buildAircraft hide', () => {
  const part = (hiddenBy?: string): AircraftModelPart => ({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array(6),
    doubleSided: false,
    glass: false,
    texture: null,
    normalMap: null,
    gloss: null,
    metalness: null,
    hiddenBy,
  });
  const model = {
    parts: [part(), part('laminar/B738/airstairs_hide'), part('laminar/B738/hud_disable')],
    textures: {},
    boundsMin: [0, 0, 0],
    boundsMax: [1, 0, 1],
    triangleCount: 3,
  } as unknown as AircraftModel;
  const shown = (object: { traverse: (each: (o: object) => void) => void }) => {
    const visible: boolean[] = [];
    object.traverse((each) => {
      if (each instanceof Mesh) visible.push(each.visible);
    });
    return visible;
  };

  it('hides the parts of each dataref asked, and shows them again', async () => {
    const built = await buildAircraft(model, 1);
    expect(shown(built.object)).toEqual([true, true, true]);
    built.hide(new Set(['laminar/B738/airstairs_hide']));
    expect(shown(built.object)).toEqual([true, false, true]);
    built.hide(new Set(['laminar/B738/hud_disable', 'uh60m/kill/gears']));
    expect(shown(built.object)).toEqual([true, true, false]);
    built.hide(new Set());
    expect(shown(built.object)).toEqual([true, true, true]);
    built.dispose();
  });
});

describe('decodeTexture', () => {
  const levelBuffer = (texture: CompressedTexture | null) =>
    (texture?.mipmaps[0] as unknown as { data: Uint8Array } | undefined)?.data.buffer;

  it('reads a DDS where it lies, without a second copy of the file', async () => {
    const file = ddsFixture(8, 8, 'DXT5', 16);
    const texture = (await decodeTexture(
      { format: 'dds', data: file },
      true,
      1
    )) as CompressedTexture;
    expect(texture.image.width).toBe(8);
    expect(levelBuffer(texture)).toBe(file.buffer);
  });

  it('copies a DDS that is part of a larger buffer', async () => {
    const file = ddsFixture(8, 8, 'DXT5', 16);
    const whole = new Uint8Array(file.byteLength + 32);
    whole.set(file, 32);
    const texture = (await decodeTexture(
      { format: 'dds', data: whole.subarray(32) },
      true,
      1
    )) as CompressedTexture;
    expect(texture.image.width).toBe(8);
    expect(levelBuffer(texture)).not.toBe(whole.buffer);
  });
});

describe('buildAircraft pictures', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A PNG's header is all the build reads of it here: decoding is stood in for. */
  const png = pngHeader(1024, 1024);
  const model = {
    parts: [
      {
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]),
        normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
        uvs: new Float32Array(6),
        doubleSided: false,
        glass: false,
        texture: 'fuselage',
        normalMap: null,
        gloss: null,
        metalness: null,
      },
    ],
    textures: { fuselage: { format: 'png', data: png } },
    boundsMin: [0, 0, 0],
    boundsMax: [1, 0, 1],
    triangleCount: 1,
  } as unknown as AircraftModel;
  const decoder = () => {
    const made: { width: number; height: number; close: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal('createImageBitmap', () => {
      const bitmap = { width: 1024, height: 1024, close: vi.fn() };
      made.push(bitmap);
      return Promise.resolve(bitmap);
    });
    return made;
  };
  const mapOf = (object: { traverse: (each: (o: object) => void) => void }) => {
    let map: MeshPhysicalMaterial['map'] = null;
    object.traverse((each) => {
      if (each instanceof Mesh) map = (each.material as MeshPhysicalMaterial).map;
    });
    if (!map) throw new Error('no texture on the model');
    return map as NonNullable<MeshPhysicalMaterial['map']>;
  };

  it('keeps every decoded picture when more than one renderer may draw it', async () => {
    const made = decoder();
    const built = await buildAircraft(model, 1);
    const map = mapOf(built.object);
    map.onUpdate?.(map);
    expect(made[0]?.close).not.toHaveBeenCalled();
    expect(map.image).toBe(made[0]);
    built.dispose();
    expect(made[0]?.close).toHaveBeenCalledTimes(1);
  });

  it('frees a decoded picture once its one renderer has it', async () => {
    const made = decoder();
    const built = await buildAircraft(model, 1, { oneRenderer: true });
    const map = mapOf(built.object);
    expect(made[0]?.close).not.toHaveBeenCalled();
    map.onUpdate?.(map);
    expect(made[0]?.close).toHaveBeenCalledTimes(1);
    expect(map.image).toEqual({ width: 1024, height: 1024 });
    built.dispose();
  });

  it('decodes the freed pictures again for another reader, then frees them', async () => {
    const made = decoder();
    const built = await buildAircraft(model, 1, { oneRenderer: true });
    const map = mapOf(built.object);
    const version = map.version;
    map.onUpdate?.(map);

    const putAway = await built.pictures();
    expect(made).toHaveLength(2);
    expect(map.image).toBe(made[1]);
    // Not sent to the graphics card again: it has the picture already.
    expect(map.version).toBe(version);

    putAway();
    expect(made[1]?.close).toHaveBeenCalledTimes(1);
    expect(map.image).toEqual({ width: 1024, height: 1024 });
    built.dispose();
  });

  it('decodes nothing again while the pictures are still held', async () => {
    const made = decoder();
    const built = await buildAircraft(model, 1, { oneRenderer: true });
    const putAway = await built.pictures();
    expect(made).toHaveLength(1);
    putAway();
    expect(made[0]?.close).not.toHaveBeenCalled();
    built.dispose();
  });
});
