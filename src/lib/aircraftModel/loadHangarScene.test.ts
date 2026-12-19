import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseLightTable } from './lightTable';
import { loadHangarScene } from './loadHangarScene';

let root: string;

const TRIANGLE = [
  'VT 0 0 0 0 1 0 0 0',
  'VT 1 0 0 0 1 0 1 0',
  'VT 0 0 -1 0 1 0 0 1',
  'IDX 0',
  'IDX 1',
  'IDX 2',
  'TRIS 0 3',
];

function write(relative: string, content: string): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hangar-scene-'));
  const dir = 'Common_Elements/Hangars';
  // The shape of Laminar's `hangar_88x86_1_open.agp`: 1 px is 0.5 m here.
  write(
    `${dir}/hangar_88x86_1_open.agp`,
    [
      'A',
      '1000',
      'AG_POINT',
      'TEXTURE_SCALE 200 100',
      'OBJECT app_hangar1_door1.obj',
      'OBJECT app_hangar1_ext1.obj',
      'OBJECT app_hangar1_int2.obj',
      'OBJECT lib/airport/Common_Elements/Parking/Bollard.obj',
      'OBJECT light2_ceil.obj',
      'TEXTURE_WIDTH 100',
      'TILE 0 0 100 100',
      'OBJ_GRADED 50 10 0 0 1 1',
      'OBJ_GRADED 50 10 0 1 1 1',
      'OBJ_GRADED 50 10 0 2 1 1',
      'OBJ_DRAPED 60 20 0 3 4 5',
      'OBJ_DELTA 70 30 90 20 4 5 5',
      'ANCHOR_PT 50 10',
    ].join('\n')
  );
  const hall = ['TEXTURE ../../textures/hangars_2_ALB.png', ...TRIANGLE].join('\n');
  write(`${dir}/app_hangar1_int2.obj`, hall);
  write(`${dir}/app_hangar1_ext1.obj`, hall);
  write(`${dir}/app_hangar1_door1.obj`, hall);
  // Laminar's ceiling lamp: warm white, 12 500 cd, straight down, with a 1 m arm north of its origin.
  write(
    `${dir}/light2_ceil.obj`,
    [
      ...TRIANGLE,
      'LIGHT_PARAM spot_params_sp_pm 0 -0.1 -1 1 0.9 0.8 1 12500cd 0 -1 0 0.42261825',
    ].join('\n')
  );
  write('textures/hangars_2_ALB.png', 'cladding');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** The spot's line as it stands in X-Plane 12's `lights.txt`. */
const LIGHTS = parseLightTable(
  [
    'LIGHT_PARAM_DEF spot_params_sp_pm 9 R G B A INTENSITY DX DY DZ WIDTH',
    'SPILL_HW_DIR spot_params_sp_pm R G B A INTENSITY DX DY DZ WIDTH 0',
  ].join('\n')
);

describe('loadHangarScene', () => {
  it('keeps the interior and the lamps, the door apart, and leaves out the shell and library objects', async () => {
    const scene = await loadHangarScene(root, LIGHTS);
    expect(scene?.structure.parts).toHaveLength(2); // hall and lamp body
    expect(scene?.door?.parts).toHaveLength(1);
    expect(Object.keys(scene?.structure.textures ?? {})).toEqual(['textures/hangars_2_ALB']);
  });

  it('puts each lamp where the assembly places it, turned with its object', async () => {
    const scene = await loadHangarScene(root, LIGHTS);
    expect(scene?.lights).toHaveLength(1);
    const lamp = scene?.lights[0];
    expect(lamp?.intensity).toBe(12500);
    expect(lamp?.color).toEqual([1, 0.9, 0.8]);
    expect(lamp?.coneCos).toBeCloseTo(0.4226, 4);
    // 10 m east and 10 m north of the anchor, 20 m up; the arm, turned 90° clockwise, points east.
    expect(lamp?.position[0]).toBeCloseTo(11, 6);
    expect(lamp?.position[1]).toBeCloseTo(19.9, 6);
    expect(lamp?.position[2]).toBeCloseTo(-10, 6);
    expect(lamp?.direction[1]).toBe(-1);
  });

  it('stands equipment along the walls, measured from the hall it found', async () => {
    expect((await loadHangarScene(root, LIGHTS))?.props).toBeNull();
    write(
      'Ramp_Equipment/Tow_Tractor_1.obj',
      ['TEXTURE ../textures/hangars_2_ALB.png', ...TRIANGLE].join('\n')
    );
    const scene = await loadHangarScene(root, LIGHTS);
    expect(scene?.props?.parts).toHaveLength(1);
    // The hall with its lamp spans x 0..11 and ends at z 0; the tug's origin is 2 m in from the
    // right wall and 26 m back from the door.
    expect(scene?.props?.boundsMin[0]).toBeCloseTo(11 - 2, 6);
    expect(scene?.props?.boundsMax[2]).toBeCloseTo(0 - 26, 6);
    // The hall's own size is not changed by what stands in it.
    expect(scene?.structure.boundsMax[0]).toBeCloseTo(11, 6);
  });

  it('gives nothing when the installation has no such hangar', async () => {
    fs.rmSync(path.join(root, 'Common_Elements'), { recursive: true });
    expect(await loadHangarScene(root, LIGHTS)).toBeNull();
  });
});
