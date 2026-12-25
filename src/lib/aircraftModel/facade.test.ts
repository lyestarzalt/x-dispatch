import { describe, expect, it } from 'vitest';
import { layFence, parseFacadeFence } from './facade';

/** One triangle of a segment running `length` metres along -z, carrying posts at `posts`. */
function segment(id: number, length: number, posts: number[]): string {
  return [
    `SEGMENT ${id}`,
    'MESH 0 5000.000000 1 3 3',
    'VERTEX 0 0 0	1 0 0	0 0',
    `VERTEX 0 0 -${length}	1 0 0	1 0`,
    'VERTEX 0 2.5 0	1 0 0	0 1',
    'IDX 0 1 2',
    'MESH 0 100.000000 1 3 3',
    'VERTEX 0 0 0	1 0 0	0 0',
    ...posts.map((z) => `ATTACH_GRADED 1 0.000000 0.000000 -${z} 0.000000`),
  ].join('\n');
}

// The shape of X-Plane's airport fence: a start, 9 m panels with a post every 3 m, an end.
const FACADE = [
  'A',
  '1000',
  'FACADE',
  'RING 0',
  'SHADER_WALL',
  'TEXTURE ..\\..\\textures\\fencing_ALB.png',
  'NO_BLEND 0.5',
  'OBJ gnd_fence_1m.obj',
  'OBJ fence_pole_1.obj',
  segment(0, 3, [0]),
  segment(1, 9, [0, 3, 6]),
  segment(2, 3, [0, 3]),
  'SEGMENT_CURVED 3',
  'MESH 0 5000.000000 1 3 3',
  'VERTEX 0 0 0	1 0 0	0 0',
  'FLOOR apt_1',
  'WALL 0 10000 0 0 fence',
  'SPELLING 2',
  'SPELLING 0 1 2',
  'SPELLING 0 1 1 1 2',
  'WALL 0 0 0 0 gate',
  'SPELLING 0 1 1 1 1 1 1 2',
].join('\n');

describe('parseFacadeFence', () => {
  it('builds the first wall from its longest spelling', () => {
    const fence = parseFacadeFence(FACADE);
    expect(fence?.texture).toBe('../../textures/fencing_ALB.png');
    expect([fence?.start.length, fence?.panel.length, fence?.end.length]).toEqual([3, 9, 3]);
    expect(fence?.panel.attached.map((post) => [post.object, post.z])).toEqual([
      ['fence_pole_1.obj', -0],
      ['fence_pole_1.obj', -3],
      ['fence_pole_1.obj', -6],
    ]);
    // The far mesh of a segment is not read into the near one.
    expect(fence?.panel.mesh.indices).toHaveLength(3);
  });

  it('gives null when the wall names a segment the file lacks', () => {
    expect(parseFacadeFence(FACADE.replace('SPELLING 0 1 1 1 2', 'SPELLING 0 1 1 1 7'))).toBeNull();
  });
});

describe('layFence', () => {
  const fence = parseFacadeFence(FACADE);
  if (!fence) throw new Error('fixture');

  it('fits as many panels as the run holds between its start and end, never past its end', () => {
    const { laid, attached } = layFence(fence, [0, 0], [35, 0]);
    expect(laid.map((piece) => piece.segment.length)).toEqual([3, 9, 9, 9, 3]);
    expect(laid.map((piece) => Math.round(piece.x))).toEqual([0, 3, 12, 21, 30]);
    // Running along +x is heading 90, posts every 3 m from the start to the end.
    expect(laid.every((piece) => Math.round(piece.heading) === 90)).toBe(true);
    const postsAt = attached.map((post) => Math.round(post.x)).sort((a, b) => a - b);
    expect(postsAt).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33]);
    expect(attached.every((post) => Math.abs(post.z) < 1e-9)).toBe(true);
  });
});
