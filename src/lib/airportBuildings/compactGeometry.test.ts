import { describe, expect, it } from 'vitest';
import { compactGeometry } from './compactGeometry';

/** A wall panel 4 m wide and 3 m tall facing south (+z), as two triangles of three corners each. */
const QUAD = {
  positions: Float32Array.from([0, 0, 0, 4, 0, 0, 4, 3, 0, 0, 0, 0, 4, 3, 0, 0, 3, 0]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  uvs: Float32Array.from([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]),
};

describe('compactGeometry', () => {
  it('keeps a corner two triangles share once', () => {
    const compact = compactGeometry(QUAD.positions, QUAD.normals, QUAD.uvs);
    expect(compact.positions).toHaveLength(4 * 3);
    expect(compact.uvs).toHaveLength(4 * 2);
    expect([...compact.indices]).toEqual([0, 1, 2, 0, 2, 3]);
    expect(compact.indices).toBeInstanceOf(Uint16Array);
    expect([...compact.normals.subarray(0, 3)]).toEqual([0, 0, 127]);
  });

  it('draws the same triangles as before', () => {
    const compact = compactGeometry(QUAD.positions, QUAD.normals, QUAD.uvs);
    const drawn = [...compact.indices].flatMap((i) => [
      ...compact.positions.subarray(3 * i, 3 * i + 3),
    ]);
    expect(drawn).toEqual([...QUAD.positions]);
  });

  it("carries each corner's anchor and keeps apart corners of two buildings at one place", () => {
    // The two triangles belong to buildings whose middles are 50 m apart.
    const anchors = Float32Array.from([10, 20, 10, 20, 10, 20, 60, 20, 60, 20, 60, 20]);
    const compact = compactGeometry(QUAD.positions, QUAD.normals, QUAD.uvs, anchors);
    expect(compact.positions).toHaveLength(6 * 3);
    const drawn = [...compact.indices].flatMap((i) => [
      ...(compact.anchors?.subarray(2 * i, 2 * i + 2) ?? []),
    ]);
    expect(drawn).toEqual([...anchors]);

    const one = compactGeometry(QUAD.positions, QUAD.normals, QUAD.uvs, anchors.fill(10));
    expect(one.positions).toHaveLength(4 * 3);
    expect(one.anchors).toHaveLength(4 * 2);
  });

  it('gives no anchors when none were given', () => {
    expect(compactGeometry(QUAD.positions, QUAD.normals, QUAD.uvs).anchors).toBeUndefined();
  });

  it('keeps apart corners at one place that differ in texture or in normal', () => {
    const uvs = QUAD.uvs.slice();
    uvs[6] = 0.5;
    expect(compactGeometry(QUAD.positions, QUAD.normals, uvs).positions).toHaveLength(5 * 3);
    const normals = QUAD.normals.slice();
    normals.set([1, 0, 0], 9);
    expect(compactGeometry(QUAD.positions, normals, QUAD.uvs).positions).toHaveLength(5 * 3);
  });

  it('gives nothing for nothing', () => {
    const none = new Float32Array(0);
    expect(compactGeometry(none, none, none).indices).toHaveLength(0);
  });
});
