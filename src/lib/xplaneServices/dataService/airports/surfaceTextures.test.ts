import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSurfaceTexture, surfacePavementFile } from './surfaceTextures';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** An X-Plane folder holding one pavement file and a one-block DXT1 texture, all red. */
function xplaneWith(pol: string, texture: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'surface-'));
  made.push(root);
  const base = path.join(root, 'Resources', 'default scenery', 'sim objects', 'apt_pavement');
  fs.mkdirSync(path.join(base, 'pavement'), { recursive: true });
  fs.mkdirSync(path.join(base, 'textures'), { recursive: true });
  fs.writeFileSync(
    path.join(base, 'pavement', pol),
    `A\n850\nDRAPED_POLYGON\n\nTEXTURE ../textures/${texture}.png\nSCALE 18 18\n`
  );
  const dds = new Uint8Array(128 + 8);
  const view = new DataView(dds.buffer);
  view.setUint32(0, 0x20534444, true);
  view.setUint32(12, 4, true);
  view.setUint32(16, 4, true);
  view.setUint32(28, 1, true);
  view.setUint32(84, 0x31545844, true); // 'DXT1'
  view.setUint16(128, 0xf800, true);
  fs.writeFileSync(path.join(base, 'textures', `${texture}.dds`), dds);
  return root;
}

describe('surfacePavementFile', () => {
  it('names the taxiway file of a texture', () => {
    expect(surfacePavementFile('asphalt_5b')).toBe('twy_asphalt_5b.pol');
    expect(surfacePavementFile('grass')).toBe('twy_grass_1.pol');
    expect(surfacePavementFile('snow')).toBe('twy_snow.pol');
  });

  it('names the runway file of a runway texture', () => {
    expect(surfacePavementFile('concrete_3a_rwy')).toBe('rwy_concrete_3a.pol');
    expect(surfacePavementFile('asphalt_2b_rwy')).toBeNull();
  });

  it('refuses anything that is not a surface texture', () => {
    expect(surfacePavementFile('../../secret')).toBeNull();
    expect(surfacePavementFile('water')).toBeNull();
  });
});

describe('loadSurfaceTexture', () => {
  it('reads the DDS beside the PNG a pavement names', async () => {
    const root = xplaneWith('twy_asphalt_5b.pol', 'asphalt_5b_ALB');
    const pixels = await loadSurfaceTexture(root, 'asphalt_5b');
    expect(pixels?.width).toBe(4);
    expect([...(pixels?.rgba.subarray(0, 4) ?? [])]).toEqual([255, 0, 0, 255]);
  });

  it('is null when X-Plane has no such file', async () => {
    const root = xplaneWith('twy_asphalt_5b.pol', 'asphalt_5b_ALB');
    expect(await loadSurfaceTexture(root, 'concrete_1a')).toBeNull();
    expect(await loadSurfaceTexture(root, 'nope')).toBeNull();
  });
});
