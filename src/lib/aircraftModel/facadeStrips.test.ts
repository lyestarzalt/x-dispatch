import { describe, expect, it } from 'vitest';
import { buildStripFacade, fitStrips, parseFacadeStrips } from './facadeStrips';

/**
 * The shape of X-Plane's light-industry warehouse (`IL90x30x8v1.fac`, 1000 autogen): one
 * picture of 2048 px covering 204.8 m across and up, so a 60 px column is 6 m wide.
 */
const WAREHOUSE = `A
800
FACADE

RING 1
SHADER_WALL
TEXTURE ../textures\\IndustryLightFlat2_ALB.png
SHADER_ROOF
TEXTURE ../textures\\IndustryLightRoof.png
TEX_SIZE 2048 2048
ROOF_SCALE 0 0 512 512 1024 1024 95 41
TEX_SIZE 2048 2048
WALL 0 200 330 30
SCALE 204.8 204.8
LEFT 0 20
CENTER 20 80
CENTER 80 140
RIGHT 140 160
BOTTOM 1000 1050
MIDDLE 1050 1080
TOP 1080 1090
`;

/** 20 m by 10 m, counter-clockwise seen from above (z runs south). */
const OUTLINE: [number, number][] = [
  [0, 0],
  [20, 0],
  [20, -10],
  [0, -10],
];

describe('parseFacadeStrips', () => {
  it('reads the wall picture, its strips and the roof part', () => {
    const facade = parseFacadeStrips(WAREHOUSE);
    expect(facade?.wallTexture).toBe('../textures/IndustryLightFlat2_ALB.png');
    expect(facade?.roofTexture).toBe('../textures/IndustryLightRoof.png');
    expect(facade?.walls).toHaveLength(1);
    expect(facade?.walls[0]?.centre).toHaveLength(2);
    expect(facade?.walls[0]?.left[0]?.[1]).toBeCloseTo(20 / 2048);
    expect(facade?.roof?.to).toEqual([0.5, 0.5]);
  });

  it('is null for a file with no wall', () => {
    expect(parseFacadeStrips('A\n800\nFACADE\nRING 1\n')).toBeNull();
  });
});

describe('fitStrips', () => {
  it('takes as many repeating strips as come nearest the length, then fits them to it', () => {
    // Ends of 2 m each and centres of 6 m on 20 m: 2 + 6 + 6 + 6 + 2 = 22 is nearer than 16.
    const row = fitStrips([[0, 0.02]], [[0.02, 0.08]], [[0.14, 0.16]], 100, 20);
    expect(row).toHaveLength(5);
    expect(row[0]?.from).toBe(0);
    expect(row[row.length - 1]?.to).toBeCloseTo(20);
  });
});

describe('buildStripFacade', () => {
  const facade = parseFacadeStrips(WAREHOUSE);
  if (!facade) throw new Error('fixture did not parse');
  const { walls, roof } = buildStripFacade(facade, OUTLINE, [null, null, null, null], 8);

  it('stands the walls on the outline at the height asked for', () => {
    const ys = walls.positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBeCloseTo(8);
    const xs = walls.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(20);
  });

  it('winds every wall triangle counter-clockwise seen from outside', () => {
    for (let i = 0; i + 8 < walls.positions.length; i += 9) {
      const at = (k: number): number => walls.positions[i + k] ?? 0;
      const u = [at(3) - at(0), at(4) - at(1), at(5) - at(2)] as const;
      const v = [at(6) - at(0), at(7) - at(1), at(8) - at(2)] as const;
      const face =
        (u[1] * v[2] - u[2] * v[1]) * (walls.normals[i] ?? 0) +
        (u[0] * v[1] - u[1] * v[0]) * (walls.normals[i + 2] ?? 0);
      expect(face).toBeGreaterThan(0);
    }
    // The first side runs east along the south edge: its outside is south (+z).
    expect(walls.normals[2]).toBeCloseTo(1);
  });

  it('closes the top with the roof part of the picture', () => {
    expect(roof.positions.length).toBe(18);
    expect(roof.positions.filter((_, i) => i % 3 === 1).every((y) => y === 8)).toBe(true);
    expect(Math.max(...roof.uvs)).toBeCloseTo(0.5);
  });
});
