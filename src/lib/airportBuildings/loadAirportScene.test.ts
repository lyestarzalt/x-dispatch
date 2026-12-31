import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDsf, pool } from '@/lib/parsers/dsf/dsfFixture';
import { loadAirportScene } from './loadAirportScene';

/**
 * An add-on airport's tile in the shape of Aerosoft's Nice (LFMN): its own objects by their
 * path in the pack, one from a library, none marked with the airport. The hangar stands at
 * the airport twice and once 30 km east of it.
 */
const TILE = buildDsf({
  properties: [],
  objects: ['Objects/hangar.obj', 'lib/airport/landscape/apron_light.obj', 'Objects/missing.obj'],
  polygons: [],
  pools: [
    pool([
      { values: [7.21, 7.22, 7.6, 7.215], multiplier: 1, offset: 7, encoding: 0 },
      { values: [43.66, 43.66, 43.66, 43.661], multiplier: 1, offset: 43, encoding: 0 },
      { values: [0, 90, 0, 0], multiplier: 360, offset: 0, encoding: 0 },
    ]),
  ],
  commands: [
    ...[1, 0, 0],
    ...[3, 0, 7, 0, 0], // hangar
    ...[3, 0, 7, 1, 0], // hangar, turned
    ...[3, 0, 7, 2, 0], // hangar, 30 km away
    ...[3, 1, 7, 3, 0], // lamp mast from the library
    ...[3, 2, 7, 3, 0], // an object the pack does not have
  ],
});

/** A wall as OBJ8 text: `width` across and `height` tall, one quad. */
function wallObj(width: number, height: number): string {
  const corners = [
    [-width / 2, 0, 0],
    [width / 2, 0, 0],
    [width / 2, height, 6],
    [-width / 2, height, 6],
  ];
  return [
    'I',
    '800',
    'OBJ',
    '',
    'POINT_COUNTS 4 0 0 6',
    ...corners.map((c) => `VT ${c.join(' ')} 0 1 0 0 0`),
    ...[0, 1, 2, 0, 2, 3].map((index) => `IDX ${index}`),
    'TRIS 0 6',
    '',
  ].join('\n');
}

let xplanePath: string;
const PACK = 'Aerosoft - LFMN Nice';

beforeAll(() => {
  xplanePath = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-scene-'));
  const pack = path.join(xplanePath, 'Custom Scenery', PACK);
  fs.mkdirSync(path.join(pack, 'Earth nav data', '+40+000'), { recursive: true });
  fs.writeFileSync(path.join(pack, 'Earth nav data', '+40+000', '+43+007.dsf'), TILE);
  fs.mkdirSync(path.join(pack, 'Objects'));
  fs.writeFileSync(path.join(pack, 'Objects', 'hangar.obj'), wallObj(30, 12));
  const library = path.join(xplanePath, 'Resources', 'default scenery', 'airport scenery');
  fs.mkdirSync(path.join(library, 'Lighting'), { recursive: true });
  fs.writeFileSync(
    path.join(library, 'library.txt'),
    'A\n800\nLIBRARY\n\nEXPORT lib/airport/landscape/apron_light.obj Lighting/mast.obj\n'
  );
  fs.writeFileSync(path.join(library, 'Lighting', 'mast.obj'), wallObj(1, 30));
});

afterAll(() => {
  fs.rmSync(xplanePath, { recursive: true, force: true });
});

describe('loadAirportScene, add-on airport', () => {
  const request = { icao: 'LFMN', latitude: 43.66, longitude: 7.215 };

  it("builds the pack's own objects and the library's, each once with its places", async () => {
    const scene = await loadAirportScene({ ...request, xplanePath, pack: PACK });
    expect(scene?.objects).toHaveLength(2);
    const [hangar, mast] = scene?.objects ?? [];
    // Two of the three hangars are at the airport; the one 30 km off is not its own.
    expect(hangar?.places).toHaveLength(2 * 4);
    expect(hangar?.places[7]).toBeCloseTo(90, 1);
    expect(mast?.places).toHaveLength(4);
    // An object on the ground stands at the ground's height where it is.
    expect([...(hangar?.anchors ?? [])]).toEqual([
      hangar?.places[0],
      hangar?.places[2],
      hangar?.places[4],
      hangar?.places[6],
    ]);
    expect(mast?.anchors).toHaveLength(2);
    // A quad: four corners kept for its two triangles.
    expect(hangar?.pieces[0]?.positions).toHaveLength(4 * 3);
    expect(hangar?.pieces[0]?.indices).toHaveLength(6);
    expect(scene?.triangles).toBe(2 * 2 + 2);
  });

  it('reads nothing of the pack for an airport asked for without it', async () => {
    expect(await loadAirportScene({ ...request, xplanePath })).toBeNull();
  });
});
