import { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import { buildAircraft, pngSize } from './buildAircraft';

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
