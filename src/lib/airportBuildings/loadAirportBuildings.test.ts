import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { airportFilter, buildDsf, pool } from '@/lib/parsers/dsf/dsfFixture';
import { parseDsfPlacements } from '@/lib/parsers/dsf/placements';
import { ringArea, ringInMetres } from './footprint';
import { buildingsGeoJSON } from './geojson';
import {
  buildingTiles,
  buildingsFromPlacements,
  loadAirportBuildings,
} from './loadAirportBuildings';

/** Marseille's tile, cut down: one terminal facade, one fence, a hangar, a lamp, and a hangar of the next airport. */
const TILE = buildDsf({
  properties: [
    ['sim/filter/aptid', 'LFML'],
    ['sim/filter/aptid', 'LFMA'],
  ],
  objects: [
    'lib/airport/hangars/gabled/25x20/white.obj',
    'lib/airport/Common_Elements/Lighting/Omni_Parking_Lit.obj',
    'lib/airport/hangars/assembled.agp',
  ],
  polygons: [
    'lib/airport/Modern_Airports/Terminal_kit/term_building_Tall_01.fac',
    'lib/airport/Common_Elements/Fence_Facades/Fence.fac',
  ],
  pools: [
    pool([
      { values: [5.21, 5.22, 5.23], multiplier: 1, offset: 5, encoding: 0 },
      { values: [43.43, 43.44, 43.45], multiplier: 1, offset: 43, encoding: 0 },
      { values: [0, 90, 0], multiplier: 360, offset: 0, encoding: 0 },
    ]),
    pool([
      { values: [5.2, 5.201, 5.201, 5.2], multiplier: 1, offset: 5, encoding: 3 },
      { values: [43.44, 43.44, 43.4405, 43.4405], multiplier: 1, offset: 43, encoding: 3 },
    ]),
  ],
  commands: [
    ...airportFilter(0),
    ...[1, 0, 0],
    ...[3, 0, 7, 0, 0], // hangar
    ...[3, 1, 7, 1, 0], // lamp
    ...[3, 2, 7, 2, 0], // assembled hangar
    ...[1, 1, 0],
    ...[3, 0, 13, 22, 0, 0, 0, 4, 0], // terminal, 22 m
    ...[3, 1, 13, 10, 0, 0, 0, 4, 0], // fence
    ...airportFilter(1),
    ...[1, 0, 0],
    ...[3, 0, 7, 1, 0], // the next airport's hangar
  ],
});

/** A box as OBJ8 text: `halfX` by `halfZ` on the ground, `height` tall. */
function boxObj(halfX: number, halfZ: number, height: number): string {
  const corners = [
    [-halfX, 0, -halfZ],
    [halfX, 0, -halfZ],
    [halfX, height, halfZ],
    [-halfX, height, halfZ],
  ];
  return [
    'I',
    '800',
    'OBJ',
    '',
    'POINT_COUNTS 4 0 0 6',
    ...corners.map((c) => `VT ${c.join(' ')} 0 1 0 0 0`),
    'IDX 0',
    'IDX 1',
    'IDX 2',
    'IDX 0',
    'IDX 2',
    'IDX 3',
    'TRIS 0 6',
    '',
  ].join('\n');
}

let xplanePath: string;

beforeAll(() => {
  xplanePath = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-buildings-'));
  const tiles = path.join(xplanePath, 'Global Scenery', 'Global Airports', 'Earth nav data');
  fs.mkdirSync(path.join(tiles, '+40+000'), { recursive: true });
  fs.writeFileSync(path.join(tiles, '+40+000', '+43+005.dsf'), TILE);
  const library = path.join(xplanePath, 'Resources', 'default scenery', 'airport scenery');
  fs.mkdirSync(path.join(library, 'Hangars'), { recursive: true });
  fs.writeFileSync(
    path.join(library, 'library.txt'),
    [
      'A',
      '800',
      'LIBRARY',
      'EXPORT lib/airport/hangars/gabled/25x20/white.obj Hangars/hangar_25x20.obj',
      'EXPORT lib/airport/hangars/gabled/25x20/white.obj Hangars/never_read.obj',
      'EXPORT lib/airport/Common_Elements/Lighting/Omni_Parking_Lit.obj Hangars/lamp.obj',
      'EXPORT lib/airport/hangars/assembled.agp Hangars/assembled.agp',
    ].join('\n')
  );
  fs.writeFileSync(path.join(library, 'Hangars', 'hangar_25x20.obj'), boxObj(12.5, 10, 9));
  fs.writeFileSync(path.join(library, 'Hangars', 'lamp.obj'), boxObj(0.2, 0.2, 15));
  fs.writeFileSync(path.join(library, 'Hangars', 'shed.obj'), boxObj(5, 5, 4));
  fs.writeFileSync(
    path.join(library, 'Hangars', 'assembled.agp'),
    [
      'A',
      '1000',
      'AG_POINT',
      'TEXTURE_SCALE 128 128',
      'OBJECT shed.obj',
      'OBJECT lib/airport/hangars/gabled/25x20/white.obj',
      'TEXTURE_WIDTH 64',
      'TILE 0 0 128 128',
      'OBJ_GRADED 64 64 0 0',
      'OBJ_DELTA 104 64 0 2 1',
      'ANCHOR_PT 64 64',
    ].join('\n')
  );
});

afterAll(() => {
  fs.rmSync(xplanePath, { recursive: true, force: true });
});

describe('loadAirportBuildings', () => {
  it('gives the airport its terminal and hangars, and nothing else', async () => {
    const buildings = await loadAirportBuildings({
      xplanePath,
      icao: 'LFML',
      latitude: 43.44,
      longitude: 5.22,
    });
    const sized = buildings.map((b) => [Math.round(ringArea(ringInMetres(b.outline))), b.heightM]);
    // The terminal facade first, then the objects in the tile's order.
    expect(sized[0]?.[1]).toBe(22);
    // The 25 m by 20 m hangar, 9 m tall.
    expect(sized[1]).toEqual([500, 9]);
    // The shed and, 20 m east and raised 2 m, the hangar again.
    expect(sized[2]?.[1]).toBe(11);
    expect(sized[2]?.[0]).toBeGreaterThan(500);
    expect(buildings).toHaveLength(3);
  });

  it('files each building under its own airport', async () => {
    const buildings = await loadAirportBuildings({
      xplanePath,
      icao: 'LFMA',
      latitude: 43.5,
      longitude: 5.37,
    });
    // LFMA's one object is the lamp's position with the hangar's model.
    expect(buildings).toHaveLength(1);
    expect(buildings[0]?.heightM).toBe(9);
  });

  it('is empty where X-Plane has no tile', async () => {
    expect(
      await loadAirportBuildings({ xplanePath, icao: 'KSEA', latitude: 47.45, longitude: -122.3 })
    ).toEqual([]);
  });
});

describe('buildingsFromPlacements', () => {
  it('skips a piece the library cannot measure', async () => {
    const placements = parseDsfPlacements(TILE);
    if (!placements) throw new Error('fixture did not parse');
    const buildings = await buildingsFromPlacements(placements, 'LFML', () =>
      Promise.resolve(null)
    );
    expect(buildings).toHaveLength(1);
  });
});

describe('buildingTiles', () => {
  it('is the airport tile alone away from an edge', () => {
    expect(buildingTiles(43.44, 5.22)).toEqual(['+43+005']);
  });

  it('adds the neighbours an airport on an edge reaches', () => {
    expect(buildingTiles(43.99, 5.98).sort()).toEqual(['+43+005', '+43+006', '+44+005', '+44+006']);
  });
});

describe('buildingsGeoJSON', () => {
  it('closes each outline and carries its height', () => {
    const data = buildingsGeoJSON([
      {
        outline: [
          [5, 43],
          [5.001, 43],
          [5.001, 43.001],
        ],
        heightM: 12,
      },
      { outline: [[5, 43]], heightM: 3 },
    ]);
    expect(data.features).toHaveLength(1);
    expect(data.features[0]?.properties.height).toBe(12);
    const ring = data.features[0]?.geometry.coordinates[0] ?? [];
    expect(ring).toHaveLength(4);
    expect(ring[3]).toEqual(ring[0]);
  });
});
