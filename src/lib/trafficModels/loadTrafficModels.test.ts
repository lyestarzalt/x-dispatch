import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  loadTrafficModel,
  matchTrafficModels,
  readTrafficModelLibrary,
  trafficModelRoots,
} from './loadTrafficModels';
import { trafficModelKey } from './types';

const INDEX = `EXPORT_NAME __Test_Airbus
OBJ8_AIRCRAFT A320_BAW
OBJ8 SOLID YES __Test_Airbus/A320/A320_BAW.obj
VERT_OFFSET 1.5
AIRLINE A320 BAW
OBJ8_AIRCRAFT A320_AFR
OBJ8 SOLID YES __Test_Airbus/A320/A320_AFR.obj
AIRLINE A320 AFR
`;

// One triangle that the gear dataref lifts by 2 m when the gear is up.
const OBJECT = `I
800
OBJ

TEXTURE A320_BAW.png
POINT_COUNTS 3 0 0 3
VT 0 0 0 0 1 0 0 0
VT 1 0 0 0 1 0 1 0
VT 0 0 1 0 1 0 0 1
IDX 0
IDX 1
IDX 2
ANIM_begin
ANIM_trans 0 2 0 0 0 0 0 1 libxplanemp/controls/gear_ratio
TRIS 0 3
ANIM_end
`;

let root: string;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'xd-csl-'));
  // A package unpacked in two parts: each has the whole index, one has the object.
  for (const part of ['part1', 'part2']) {
    await fs.mkdir(path.join(root, 'CSL', part, 'A320'), { recursive: true });
    await fs.writeFile(path.join(root, 'CSL', part, 'xsb_aircraft.txt'), INDEX);
  }
  await fs.writeFile(path.join(root, 'CSL', 'part2', 'A320', 'A320_BAW.obj'), OBJECT);
});

afterAll(() => fs.rm(root, { recursive: true, force: true }));

const heights = (positions: Float32Array) => [positions[1], positions[4], positions[7]];

describe('traffic model packages', () => {
  it('lists the folders of every pilot client under an X-Plane folder', async () => {
    const plugins = path.join(root, 'Resources', 'plugins');
    await fs.mkdir(path.join(plugins, 'xPilot'), { recursive: true });
    await fs.mkdir(path.join(plugins, 'IVAO_CSL'), { recursive: true });
    const roots = await trafficModelRoots(root, '/own/folder');
    expect(roots[0]).toBe('/own/folder');
    expect(roots).toContain(path.join(plugins, 'xPilot', 'Resources', 'CSL'));
    expect(roots).toContain(path.join(plugins, 'IVAO_CSL'));
    expect(roots).toContain(path.join(root, 'Custom Data', 'CSL'));
  });

  it('keeps only the models whose object file is on disk, found in whichever part has it', async () => {
    const library = await readTrafficModelLibrary([root]);
    expect([...library.models.keys()]).toEqual(['A320_BAW']);
    expect(
      matchTrafficModels(library, [
        ['A320', 'BAW'],
        ['A20N', 'AFR'],
        ['B738', null],
      ])
    ).toEqual([{ id: 'A320_BAW', painted: true }, { id: 'A320_BAW', painted: false }, null]);
  });

  it('reads a model with its gear down and up, stood on the ground', async () => {
    const library = await readTrafficModelLibrary([root]);
    const model = await loadTrafficModel(library, trafficModelKey('A320_BAW', true));
    expect(heights(model?.gearDown[0]?.positions ?? new Float32Array())).toEqual([1.5, 1.5, 1.5]);
    expect(heights(model?.gearUp[0]?.positions ?? new Float32Array())).toEqual([3.5, 3.5, 3.5]);
    expect(model?.sizeM).toBe(1);
    // The paint the object names is not in the package: the shape is drawn bare.
    expect(model?.texture).toBeNull();
  });

  it('gives nothing for a model the packages do not have', async () => {
    const library = await readTrafficModelLibrary([root]);
    expect(await loadTrafficModel(library, 'B738_RYR')).toBeNull();
  });
});
