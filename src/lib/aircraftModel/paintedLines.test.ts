import { describe, expect, it } from 'vitest';
import { paintRibbons } from './paintedLines';

// X-Plane 12's taxiway centre line (`1_single_taxi.lin`): pixels 46 to 62 of 1024, the texture
// covering 12 m across and 3 m along.
const TAXI = { left: 46 / 1024, right: 62 / 1024, covers: [12, 3] as [number, number] };

describe('paintRibbons', () => {
  it('lays a straight line as two triangles as wide as its paint, faced up', () => {
    const { positions, normals, uvs } = paintRibbons([
      {
        points: [
          [0, 0],
          [10, 0],
        ],
        strip: TAXI,
      },
    ]);
    expect(positions).toHaveLength(18);
    const zs = [...positions].filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo((16 / 1024) * 12, 6);
    expect([...normals].filter((_, i) => i % 3 === 1).every((y) => y === 1)).toBe(true);
    // The texture repeats along: 10 m of a 3 m texture.
    const vs = [...uvs].filter((_, i) => i % 2 === 1);
    expect(Math.max(...vs)).toBeCloseTo(10 / 3, 6);
    const us = [...uvs].filter((_, i) => i % 2 === 0);
    expect(Math.min(...us)).toBeCloseTo(TAXI.left, 6);
    expect(Math.max(...us)).toBeCloseTo(TAXI.right, 6);
    // Counter-clockwise from above: the first triangle's normal points up.
    const [ax, , az, bx, , bz, cx, , cz] = positions as unknown as number[];
    const up = (bz! - az!) * (cx! - ax!) - (bx! - ax!) * (cz! - az!);
    expect(up).toBeGreaterThan(0);
  });

  it('keeps the width round a right-angle corner', () => {
    const { positions } = paintRibbons([
      {
        points: [
          [0, 0],
          [10, 0],
          [10, -10],
        ],
        strip: TAXI,
      },
    ]);
    const half = (16 / 1024) * 6;
    // The corner's two edge points lie on the bisector, half the width out from each leg.
    const corner = [...positions].reduce<number[][]>((all, _, i) => {
      if (i % 3 === 0) all.push([positions[i]!, positions[i + 2]!]);
      return all;
    }, []);
    const atCorner = corner.filter(([x, z]) => Math.abs(x! - 10) < 0.5 && Math.abs(z!) < 0.5);
    for (const [x, z] of atCorner) {
      expect(Math.abs(Math.abs(x! - 10) - half)).toBeLessThan(1e-6);
      expect(Math.abs(Math.abs(z!) - half)).toBeLessThan(1e-6);
    }
  });
});
