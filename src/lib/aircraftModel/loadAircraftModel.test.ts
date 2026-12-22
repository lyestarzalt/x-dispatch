import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ddsFixture } from './ddsFixture';
import { loadAircraftModel, loadLiveryPaint, pilotEye, restingPitch } from './loadAircraftModel';

vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return { default: { main: channel, data: channel, launcher: channel, security: channel } };
});

let root: string;
let aircraftRoot: string;
let acfPath: string;

const TRIANGLE = [
  'VT 0 0 0 0 1 0 0 0',
  'VT 1 0 0 0 1 0 1 0',
  'VT 0 0 1 0 1 0 0 1',
  'IDX 0',
  'IDX 1',
  'IDX 2',
  'TRIS 0 3',
];

function write(relative: string, content: string | Uint8Array): void {
  const file = path.join(aircraftRoot, 'Test', relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aircraft-model-'));
  aircraftRoot = path.join(root, 'Aircraft');
  acfPath = path.join(aircraftRoot, 'Test', 'Test.acf');
  write(
    'Test.acf',
    [
      'P _obja/0/_obj_flags 1033',
      'P _obja/0/_v10_att_file_stl cockpit.obj',
      'P _obja/1/_obj_flags 1080',
      'P _obja/1/_v10_att_file_stl fuselage.obj',
      'P _obja/1/_v10_att_y_acf_prt_ref 10',
      'P _obja/2/_obj_flags 8194',
      'P _obja/2/_v10_att_file_stl glass.obj',
      'P _obja/3/_obj_flags 0',
      'P _obja/3/_v10_att_file_stl ../../../outside.obj',
    ].join('\n')
  );
  write('objects/cockpit.obj', ['TEXTURE panel.png', ...TRIANGLE].join('\n'));
  write(
    'objects/fuselage.obj',
    ['TEXTURE fuselage.png', 'TEXTURE_NORMAL fuselage_NML.png', ...TRIANGLE].join('\n')
  );
  write('objects/glass.obj', ['TEXTURE glass.png', 'BLEND_GLASS', ...TRIANGLE].join('\n'));
  write('objects/fuselage.png', 'base paint');
  write('objects/fuselage_NML.png', 'base normal');
  write('objects/glass.png', 'glass');
  fs.writeFileSync(path.join(root, 'outside.obj'), TRIANGLE.join('\n'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const text = (data: Uint8Array | undefined) => Buffer.from(data ?? []).toString();

describe('loadAircraftModel', () => {
  it('takes a pane for glass on the .acf flag alone, as the Lancair Evolution marks its own', async () => {
    write('objects/glass.obj', ['TEXTURE glass.png', ...TRIANGLE].join('\n'));
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.parts.map((p) => [p.texture, p.glass])).toEqual([
      ['objects/fuselage', false],
      ['objects/glass', true],
    ]);
  });

  it('marks the parts of an object an add-on hides by a dataref, and no other', async () => {
    // As the Zibo 737 attaches its airstairs: shown only while its plugin says so.
    write(
      'Test.acf',
      [
        'P _obja/1/_obj_flags 1080',
        'P _obja/1/_v10_att_file_stl fuselage.obj',
        'P _obja/2/_obj_flags 28',
        'P _obja/2/_obj_hide_dataref laminar/B738/airstairs_hide',
        'P _obja/2/_v10_att_file_stl airstairs.obj',
      ].join('\n')
    );
    write('objects/airstairs.obj', TRIANGLE.join('\n'));
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.parts.map((p) => p.hiddenBy)).toEqual([undefined, 'laminar/B738/airstairs_hide']);
  });

  it('keeps the exterior objects, moved to their place, with their textures', async () => {
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.parts.map((p) => [p.texture, p.normalMap, p.glass])).toEqual([
      ['objects/fuselage', 'objects/fuselage_NML', false],
      ['objects/glass', null, true],
    ]);
    expect(model?.triangleCount).toBe(2);
    // The fuselage sits 10 ft up: 3.048 m.
    expect(model?.parts[0]?.positions[1]).toBeCloseTo(3.048, 5);
    expect(model?.boundsMin[1]).toBe(0);
    expect(model?.boundsMax[1]).toBeCloseTo(3.048, 5);
    expect(Object.keys(model?.textures ?? {})).toEqual([
      'objects/fuselage',
      'objects/fuselage_NML',
      'objects/glass',
    ]);
    expect(text(model?.textures['objects/fuselage']?.data)).toBe('base paint');
  });

  it('carries the lamps its objects declare to their place, pitched with the aircraft', async () => {
    fs.appendFileSync(acfPath, '\nP acf/_the_eqlbm 90');
    write(
      'objects/fuselage.obj',
      [
        ...TRIANGLE,
        'LIGHT_PARAM airplane_landing_bb 1 2 3 1 1 1 0 200000cd 0 0 -1 0.97',
        'LIGHT_PARAM airplane_landing_pm 1 2 3 1 1 1 0 200000cd 0 0 -1 0.97',
      ].join('\n')
    );
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.lights).toHaveLength(1);
    const lamp = model?.lights[0];
    expect(lamp).toMatchObject({ kind: 'landing', intensity: 200000, coneCos: 0.97 });
    // 10 ft up with its object, then stood on its tail: forward becomes up.
    expect(lamp?.position[0]).toBeCloseTo(1, 5);
    expect(lamp?.position[1]).toBeCloseTo(-3, 5);
    expect(lamp?.position[2]).toBeCloseTo(5.048, 5);
    expect(lamp?.direction?.[1]).toBeCloseTo(1, 5);
    expect(lamp?.direction?.[2]).toBeCloseTo(0, 5);
  });

  it("uses the livery's copy of a texture, and the aircraft's for the rest", async () => {
    write('liveries/Blue/objects/fuselage.png', 'blue paint');
    const model = await loadAircraftModel(acfPath, 'Blue', aircraftRoot);
    expect(text(model?.textures['objects/fuselage']?.data)).toBe('blue paint');
    expect(text(model?.textures['objects/fuselage_NML']?.data)).toBe('base normal');
  });

  it('prefers the .dds copy of a texture', async () => {
    write('objects/fuselage.dds', 'compressed');
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.textures['objects/fuselage']?.format).toBe('dds');
  });

  it('cuts a .dds down to the preview size, and keeps it whole when asked for more', async () => {
    write('objects/fuselage.dds', ddsFixture(16, 16, 'DXT5', 16));
    const width = (model: Awaited<ReturnType<typeof loadAircraftModel>>) => {
      const data = model?.textures['objects/fuselage']?.data ?? new Uint8Array(20);
      return new DataView(data.buffer, data.byteOffset).getUint32(16, true);
    };
    expect(width(await loadAircraftModel(acfPath, 'Default', aircraftRoot, 8))).toBe(8);
    expect(width(await loadAircraftModel(acfPath, 'Default', aircraftRoot, 16))).toBe(16);
  });

  it('reads nothing outside the Aircraft folder', async () => {
    expect(await loadAircraftModel(path.join(root, 'outside.acf'), 'Default', aircraftRoot)).toBe(
      null
    );
    write('liveries/Blue/objects/fuselage.png', 'blue paint');
    const model = await loadAircraftModel(acfPath, '../Blue', aircraftRoot);
    expect(text(model?.textures['objects/fuselage']?.data)).toBe('base paint');
    // The object two folders above the aircraft was not loaded.
    expect(model?.parts).toHaveLength(2);
  });

  it('gives null for an aircraft with no exterior object', async () => {
    write('Test.acf', 'P _obja/0/_obj_flags 1033\nP _obja/0/_v10_att_file_stl cockpit.obj');
    expect(await loadAircraftModel(acfPath, 'Default', aircraftRoot)).toBe(null);
  });

  it('rests the aircraft on all its wheels at the pitch X-Plane found for it', async () => {
    // A wheel on a strut with 0.3 m of travel, its lowest point `drop` under the object's origin.
    const wheel = (gear: number, drop: number) =>
      [
        'TEXTURE fuselage.png',
        'VT 0 0 0 0 1 0 0 0',
        'VT 1 0 0 0 1 0 1 0',
        `VT 0 ${-drop} 1 0 1 0 0 1`,
        'IDX 0',
        'IDX 1',
        'IDX 2',
        'ANIM_begin',
        `ANIM_trans 0 0 0 0 0.3 0 0 0.3 sim/flightmodel2/gear/tire_vertical_deflection_mtr[${gear}]`,
        'TRIS 0 3',
        'ANIM_end',
      ].join('\n');
    write(
      'Test.acf',
      [
        'P _obja/0/_obj_flags 0',
        'P _obja/0/_v10_att_file_stl nose.obj',
        'P _obja/1/_obj_flags 0',
        'P _obja/1/_v10_att_file_stl main.obj',
        'P acf/_the_eqlbm 0.000000000',
      ].join('\n')
    );
    write('objects/nose.obj', wheel(0, 1));
    write('objects/main.obj', wheel(1, 0.8));

    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    // The main wheel reaches 0.8 m down, so the nose strut gives 0.2 m and both stand at -0.8.
    expect(model?.boundsMin[1]).toBeCloseTo(-0.8);
    const lowest = model?.parts.map((part) =>
      Math.min(...Array.from(part.positions).filter((_, i) => i % 3 === 1))
    );
    expect(lowest?.[0]).toBeCloseTo(-0.8);
    expect(lowest?.[1]).toBeCloseTo(-0.8);
  });
});

describe('restingPitch', () => {
  it("reads the aircraft file's resting pitch, and level when it has none", () => {
    expect(restingPitch('P acf/_size_x 1\nP acf/_the_eqlbm -1.419657826\n')).toBeCloseTo(-1.4197);
    expect(restingPitch('P acf/_size_x 1\n')).toBe(0);
  });
});

describe('pilotEye', () => {
  // Laminar's Boeing 737-800: 1.64 ft left of the centreline, 2.36 ft up, 8.6 ft aft of the nose.
  const b738 =
    'P acf/_pe_xyz/0 -1.639999986\nP acf/_pe_xyz/1 2.359999895\nP acf/_pe_xyz/2 8.600000381\n';

  it('reads the eye point in metres: right, up, aft', () => {
    const [x, y, z] = pilotEye(b738, 0) ?? [];
    expect(x).toBeCloseTo(-0.4999, 3);
    expect(y).toBeCloseTo(0.7193, 3);
    expect(z).toBeCloseTo(2.6213, 3);
  });

  it('pitches it with the aircraft', () => {
    const level = pilotEye(b738, 0) ?? [0, 0, 0];
    const noseUp = pilotEye(b738, 5) ?? [0, 0, 0];
    expect(noseUp[0]).toBeCloseTo(level[0]);
    expect(noseUp[1]).toBeLessThan(level[1]);
    expect(Math.hypot(noseUp[1], noseUp[2])).toBeCloseTo(Math.hypot(level[1], level[2]));
  });

  it('is null for a file that states none', () => {
    expect(pilotEye('P acf/_size_x 1\n', 0)).toBeNull();
  });
});

describe('loadLiveryPaint', () => {
  const STEMS = ['objects/fuselage', 'objects/fuselage_NML', 'objects/glass'];
  const painted = async (from: string, to: string) => {
    const paint = await loadLiveryPaint(acfPath, from, to, STEMS, aircraftRoot);
    if (!paint || paint.reload) return paint;
    return Object.fromEntries(
      Object.entries(paint.textures).map(([key, texture]) => [key, text(texture.data)])
    );
  };

  it('reads only what either livery paints, from the new one or the aircraft', async () => {
    write('liveries/Blue/objects/fuselage.png', 'blue paint');
    write('liveries/Red/objects/glass.png', 'red glass');
    // Blue to Red: the fuselage goes back to the aircraft's, the glass turns red, the normal
    // map is the same in both and is not read.
    expect(await painted('Blue', 'Red')).toEqual({
      'objects/fuselage': 'base paint',
      'objects/glass': 'red glass',
    });
    expect(await painted('Default', 'Blue')).toEqual({ 'objects/fuselage': 'blue paint' });
    expect(await painted('Blue', 'Default')).toEqual({ 'objects/fuselage': 'base paint' });
  });

  it('asks for the model again when either livery brings objects of its own', async () => {
    write('liveries/Blue/objects/fuselage.png', 'blue paint');
    write('liveries/Redbull/objects/Camera.obj', TRIANGLE.join('\n'));
    expect(await painted('Blue', 'Redbull')).toEqual({ reload: true });
    expect(await painted('Redbull', 'Blue')).toEqual({ reload: true });
  });

  it('asks for the model again when the old livery painted a texture nothing has for the new', async () => {
    // Blue's own night lighting: neither Red nor the aircraft has one, so the lit surface goes.
    write('liveries/Blue/objects/fuselage_LIT.png', 'blue lights');
    const paint = await loadLiveryPaint(
      acfPath,
      'Blue',
      'Red',
      [...STEMS, 'objects/fuselage_LIT'],
      aircraftRoot
    );
    expect(paint).toEqual({ reload: true });
  });

  it('reads a texture the model looked for and never found when the new livery has it', async () => {
    write(
      'objects/fuselage.obj',
      [
        'TEXTURE fuselage.png',
        'TEXTURE_LIT fuselage_LIT.png',
        'GLOBAL_luminance 1000',
        ...TRIANGLE,
      ].join('\n')
    );
    const model = await loadAircraftModel(acfPath, 'Default', aircraftRoot);
    expect(model?.missingTextures).toContain('objects/fuselage_LIT');
    write('liveries/Red/objects/fuselage_LIT.png', 'red lights');
    const paint = await loadLiveryPaint(
      acfPath,
      'Default',
      'Red',
      [...Object.keys(model?.textures ?? {}), ...(model?.missingTextures ?? [])],
      aircraftRoot
    );
    expect(paint && !paint.reload && text(paint.textures['objects/fuselage_LIT']?.data)).toBe(
      'red lights'
    );
  });

  it('reads nothing outside the aircraft', async () => {
    write('liveries/Blue/objects/fuselage.png', 'blue paint');
    expect(await painted('Default', '../Blue')).toEqual({});
    expect(
      await loadLiveryPaint(path.join(root, 'outside.acf'), 'Default', 'Blue', STEMS, aircraftRoot)
    ).toBeNull();
  });
});
