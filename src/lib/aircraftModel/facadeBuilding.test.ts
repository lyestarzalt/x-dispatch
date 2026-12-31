import { describe, expect, it } from 'vitest';
import {
  buildFacade,
  builtHeight,
  floorFor,
  parseFacadeBuilding,
  spellFor,
} from './facadeBuilding';

/** One wall panel `length` long and `height` tall, facing +x, as a facade file writes it. */
function panel(id: number, length: number, height: number): string[] {
  return [
    `SEGMENT ${id}`,
    'MESH 0 20000 1 4 6',
    `VERTEX 0 0 0 1 0 0 0 0`,
    `VERTEX 0 ${height} 0 1 0 0 0 1`,
    `VERTEX 0 ${height} ${-length} 1 0 0 1 1`,
    `VERTEX 0 0 ${-length} 1 0 0 1 0`,
    'IDX 0 1 2 0 2 3',
    // A second mesh for far away, and the curved twin: neither is read.
    'MESH 0 40000 1 3 3',
    'VERTEX 9 9 9 1 0 0 0 0',
    'VERTEX 9 9 9 1 0 0 0 0',
    'VERTEX 9 9 9 1 0 0 0 0',
    'IDX 0 1 2',
  ];
}

const TERMINAL = [
  'A',
  '1000',
  'FACADE',
  'GRADED',
  'SHADER_WALL',
  'TEXTURE ..\\..\\textures\\Term_modern1_ALB.png',
  'TEXTURE_LIT ..\\..\\textures\\Term_modern1_LIT.png',
  'SHADER_ROOF',
  'TEXTURE ..\\..\\textures\\roof_flat_3f_ALB.png',
  'ROOF_SCALE 30 20',
  'FLOOR two_story',
  'ROOF_HEIGHT 10',
  ...panel(0, 2, 10),
  ...panel(1, 8, 10),
  'SEGMENT_CURVED 0',
  'MESH 0 20000 4 3 3',
  'VERTEX 5 5 5 1 0 0 0 0',
  'IDX 0 0 0',
  'WALL 0 100000 0 0 Solid',
  'SPELLING 0',
  'SPELLING 1',
  'SPELLING 1 0',
  'WALL 0 100000 0 0 Glass_wall',
  'SPELLING 0 0',
  'FLOOR four_story',
  'ROOF_HEIGHT 12',
  'ROOF_HEIGHT 20',
  ...panel(0, 4, 20),
  'WALL 0 100000 0 0 Solid',
  'SPELLING 0',
].join('\r\n');

/** A 20 m by 10 m rectangle, counter-clockwise seen from above (z runs south). */
const OUTLINE: [number, number][] = [
  [0, 0],
  [20, 0],
  [20, -10],
  [0, -10],
];

describe('parseFacadeBuilding', () => {
  it('reads textures, floors, segments and walls', () => {
    const facade = parseFacadeBuilding(TERMINAL);
    expect(facade?.wallTexture).toBe('../../textures/Term_modern1_ALB.png');
    expect(facade?.wallLit).toBe('../../textures/Term_modern1_LIT.png');
    expect(facade?.roofTexture).toBe('../../textures/roof_flat_3f_ALB.png');
    expect(facade?.roofScale).toEqual([30, 20]);
    expect(facade?.floors.map((floor) => floor.roofHeights)).toEqual([[10], [12, 20]]);
    const floor = facade?.floors[0];
    expect(floor?.segments.get(0)?.length).toBe(2);
    expect(floor?.segments.get(1)?.length).toBe(8);
    // Only the first mesh of the straight segment: two triangles.
    expect(floor?.segments.get(0)?.indices).toEqual([0, 1, 2, 0, 2, 3]);
    expect(floor?.walls.map((wall) => [wall.name, wall.spellings.length])).toEqual([
      ['Solid', 3],
      ['Glass_wall', 1],
    ]);
  });

  it('is null for the older kind of facade, which has no floors', () => {
    expect(parseFacadeBuilding('A\n800\nFACADE\nTEXTURE wall.png\nWALL 0 100')).toBeNull();
  });
});

describe('floorFor', () => {
  it('takes the floor whose top roof is nearest the height', () => {
    const facade = parseFacadeBuilding(TERMINAL);
    if (!facade) throw new Error('no facade');
    expect(floorFor(facade, 9)?.roofHeights).toEqual([10]);
    expect(floorFor(facade, 24)?.roofHeights).toEqual([12, 20]);
    // An airport that asks for no height at all gets the lowest floor, at its own height.
    expect(floorFor(facade, 0)?.roofHeights).toEqual([10]);
    expect(builtHeight(facade, 0)).toBe(10);
    expect(builtHeight(facade, 24)).toBe(20);
  });
});

describe('spellFor', () => {
  const facade = parseFacadeBuilding(TERMINAL);
  const floor = facade?.floors[0];
  const solid = floor?.walls[0];
  if (!floor || !solid) throw new Error('no floor');

  it('takes the row nearest the side in length', () => {
    expect(spellFor(floor, solid, 1)).toEqual([0]);
    expect(spellFor(floor, solid, 7)).toEqual([1]);
    expect(spellFor(floor, solid, 10)).toEqual([1, 0]);
  });

  it('repeats the longest row along a side longer than any', () => {
    // 43 m: four rows of 10 m, and the 3 m left takes the 2 m panel.
    expect(spellFor(floor, solid, 43)).toEqual([1, 0, 1, 0, 1, 0, 1, 0, 0]);
    // 40.5 m: what is left is under half the shortest row, so the four rows stretch.
    expect(spellFor(floor, solid, 40.5)).toEqual([1, 0, 1, 0, 1, 0, 1, 0]);
  });
});

describe('buildFacade', () => {
  const facade = parseFacadeBuilding(TERMINAL);
  if (!facade) throw new Error('no facade');

  it('lays a wall along every side, facing out, and closes the top', () => {
    const { walls, roof } = buildFacade(facade, OUTLINE, [null, null, null, null], 10);
    const xs = walls.positions.filter((_, i) => i % 3 === 0);
    const ys = walls.positions.filter((_, i) => i % 3 === 1);
    const zs = walls.positions.filter((_, i) => i % 3 === 2);
    // The walls stand on the outline and reach the roof.
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(20);
    expect(Math.min(...zs)).toBeCloseTo(-10);
    expect(Math.max(...zs)).toBeCloseTo(0);
    expect(Math.max(...ys)).toBeCloseTo(10);
    // The first side runs east along the south edge, so its outside is south (+z).
    expect(walls.normals[0]).toBeCloseTo(0);
    expect(walls.normals[2]).toBeCloseTo(1);
    // Every wall triangle is counter-clockwise seen from the side its corners face.
    for (let i = 0; i + 8 < walls.positions.length; i += 9) {
      const at = (k: number): number => walls.positions[i + k] ?? 0;
      const u = [at(3) - at(0), at(4) - at(1), at(5) - at(2)] as const;
      const v = [at(6) - at(0), at(7) - at(1), at(8) - at(2)] as const;
      const face =
        (u[1] * v[2] - u[2] * v[1]) * (walls.normals[i] ?? 0) +
        (u[2] * v[0] - u[0] * v[2]) * (walls.normals[i + 1] ?? 0) +
        (u[0] * v[1] - u[1] * v[0]) * (walls.normals[i + 2] ?? 0);
      expect(face).toBeGreaterThan(0);
    }
    // Two triangles on a 20 m by 10 m roof at 10 m, looking up.
    expect(roof.positions.length).toBe(18);
    expect(roof.positions.filter((_, i) => i % 3 === 1).every((y) => y === 10)).toBe(true);
    const [ax, , az, bx, , bz, cx, , cz] = roof.positions;
    const up =
      ((bz ?? 0) - (az ?? 0)) * ((cx ?? 0) - (ax ?? 0)) -
      ((bx ?? 0) - (ax ?? 0)) * ((cz ?? 0) - (az ?? 0));
    expect(up).toBeGreaterThan(0);
    // One copy of the roof texture covers 30 m east-west.
    expect(Math.max(...roof.uvs.filter((_, i) => i % 2 === 0))).toBeCloseTo(20 / 30);
  });

  it('builds the same walls for an outline given clockwise', () => {
    const forward = buildFacade(facade, OUTLINE, [null, null, null, null], 10);
    const backward = buildFacade(facade, [...OUTLINE].reverse(), [null, null, null, null], 10);
    expect(backward.walls.positions.length).toBe(forward.walls.positions.length);
    // Still facing out: a wall on the east side (x = 20) looks east.
    const east = backward.walls.positions.findIndex(
      (x, i) => i % 9 === 0 && x > 19.9 && (backward.walls.positions[i + 3] ?? 0) > 19.9
    );
    expect(backward.walls.normals[east]).toBeCloseTo(1);
  });

  it('gives each side the wall the airport chose for it', () => {
    // The glass wall is two 2 m panels (a 4 m row); the solid wall has a 10 m row.
    const solid = buildFacade(facade, OUTLINE, [0, 0, 0, 0], 10);
    const glass = buildFacade(facade, OUTLINE, [1, 0, 0, 0], 10);
    // South side, 20 m: solid lays two 10 m rows (4 panels), glass five 4 m rows (10 panels).
    expect(glass.walls.positions.length - solid.walls.positions.length).toBe((10 - 4) * 18);
  });

  it('builds every roof of a floor with several', () => {
    const { roof } = buildFacade(facade, OUTLINE, [], 20);
    const heights = new Set(roof.positions.filter((_, i) => i % 3 === 1));
    expect([...heights].sort((a, b) => a - b)).toEqual([12, 20]);
  });

  it('builds nothing on an outline with too few corners', () => {
    expect(buildFacade(facade, OUTLINE.slice(0, 2), [], 10).walls.positions).toEqual([]);
  });
});

/**
 * The shape of X-Plane's jet bridge tunnel (`jetway_1_glass.fac`): an open line whose pieces
 * carry objects, some with no wall of their own.
 */
const JET_BRIDGE = [
  'A',
  '1000',
  'FACADE',
  'RING 0',
  'SHADER_WALL',
  'TEXTURE ..\\..\\textures\\jetway_1_ALB.png',
  'OBJ jw_rotunda_1c.obj',
  'OBJ jw_tunnel_1_5b.obj',
  'FLOOR zero_story',
  ...panel(0, 4, 3),
  'ATTACH_GRADED 1 0 4 -2 0',
  'SEGMENT 1',
  'MESH 0 5000 1 0 0',
  'ATTACH_GRADED 0 0 4 -1.5 -180',
  'ATTACH_GRADED 7 0 0 0 0',
  'WALL 0 10000 0 0 Rotunda_jetway',
  'SPELLING 0 1',
].join('\n');

describe('attached objects', () => {
  const bridge = parseFacadeBuilding(JET_BRIDGE);
  if (!bridge) throw new Error('fixture did not parse');

  it('reads the objects a piece carries, and keeps a piece that is only that', () => {
    expect(bridge.ring).toBe(false);
    expect(bridge.objects).toEqual(['jw_rotunda_1c.obj', 'jw_tunnel_1_5b.obj']);
    const floor = floorFor(bridge, 4);
    expect(floor?.segments.get(0)?.attached).toHaveLength(1);
    // The second piece has no triangles: it is as long as where its object stands.
    expect(floor?.segments.get(1)?.length).toBe(1.5);
  });

  it('stands them along the line, turned with it', () => {
    // 5.5 m due east: the row (4 m then 1.5 m) fits as it is.
    const { attached, roof } = buildFacade(
      bridge,
      [
        [0, 0],
        [5.5, 0],
      ],
      [null, null],
      4
    );
    expect(roof.positions).toHaveLength(0);
    // The object numbered 7 is not in the file and is left out.
    expect(attached.map((held) => held.object)).toEqual([
      'jw_tunnel_1_5b.obj',
      'jw_rotunda_1c.obj',
    ]);
    const [tunnel, rotunda] = attached;
    expect(tunnel?.x).toBeCloseTo(2);
    expect(tunnel?.y).toBe(4);
    expect(tunnel?.z).toBeCloseTo(0);
    expect(tunnel?.heading).toBeCloseTo(90);
    expect(rotunda?.x).toBeCloseTo(5.5);
    expect(rotunda?.heading).toBeCloseTo(-90);
  });
});
