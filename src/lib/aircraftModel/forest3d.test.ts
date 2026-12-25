import { describe, expect, it } from 'vitest';
import { type Gathered, parseForest3D, plantMesh } from './forest3d';

// The shape of an X-Plane 12 forest: a 2D shader for the far cards, a 3D one for the meshes,
// each mesh's corners and indices, then the plants and the meshes that draw them.
const FOREST = `A
1200
FOREST
SHADER_2D
	TEXTURE ../textures/trees_bb1_ALB.png
SHADER_3D
	TEXTURE ../textures/trees_3D1_ALB.png
	BLEND_HASH 0.5
SCALE_X	2048
SCALE_Y	4096
MESH	3D_oak	0	500	3	3	2.0	0.4	10.0
VERTEX	0 0 0	0 0 -1	0.1 0.2	0 0 0.1
VERTEX	1 0 0	0 0 -1	0.3 0.2	0 0 0.1
VERTEX	0 10 0	0 0 -1	0.1 0.9	0 0 0.1
IDX	0	1	2
MESH	lod_oak	0	100	3	3	2.0	0.4	10.0
VERTEX	0 0 0	0 0 -1	0.1 0.2	0 0 0.1
VERTEX	1 0 0	0 0 -1	0.3 0.2	0 0 0.1
VERTEX	0 10 0	0 0 -1	0.1 0.9	0 0 0.1
IDX	0	1	2
GROUP 1 50
	#TREE	<s>	<t>	<w>	<h>	<off>	<frq>	<min h>	<max h>	<qds>	<lay>	<notes>
	TREE	0	2976	208	252	104	4	10	15	1	1	oak
	MESH_3D	3D_oak
	MESH_3D	lod_oak
GROUP 2 50
	#TREE2	<s>	<t>	<w>	<h>	<off>	<frq>	<min h>	<max h>	<nom h>	<lod>	<qds>	<lay>	<notes>
	TREE2	0	3840	32	16	16	6.0	1.0	1.5	1.0	2000	1	2	stump
	MESH_3D	3D_missing
	TREE2	1780	2496	88	92	44	-2.0	2.0	3.0	2.0	5000	1	2	oak_small
	MESH_3D	3D_oak
`;

describe('parseForest3D', () => {
  it('reads the 3D texture, the meshes and the plants that have one', () => {
    const forest = parseForest3D(FOREST);
    expect(forest?.texture).toBe('../textures/trees_3D1_ALB.png');
    expect([...(forest?.meshes.keys() ?? [])]).toEqual(['3D_oak', 'lod_oak']);
    // The stump's mesh is not in the file, and a plant with no share is never grown.
    expect(forest?.plants).toEqual([
      { name: 'oak', meshes: ['3D_oak', 'lod_oak'], share: 4, minHeight: 10, maxHeight: 15 },
    ]);
    const oak = forest?.meshes.get('3D_oak');
    expect(Array.from(oak?.uvs ?? [])).toEqual([0.1, 0.2, 0.3, 0.2, 0.1, 0.9].map(Math.fround));
    expect(Array.from(oak?.indices ?? [])).toEqual([0, 1, 2]);
  });

  it('gives null for a forest with no 3D shader', () => {
    expect(parseForest3D(FOREST.replace(/SHADER_3D[\s\S]*?BLEND_HASH 0.5\n/, ''))).toBeNull();
  });
});

describe('plantMesh', () => {
  const oak = parseForest3D(FOREST)?.meshes.get('3D_oak');
  if (!oak) throw new Error('fixture');

  it('stands the mesh at its place, scaled, wound counter-clockwise for three.js', () => {
    const into: Gathered = { positions: [], normals: [], uvs: [] };
    plantMesh(oak, 5, -7, 1.5, 0, into);
    // Corners 0, 2, 1: the file's clockwise order turned round.
    expect(into.positions).toEqual([5, 0, -7, 5, 15, -7, 6.5, 0, -7]);
    expect(into.uvs.map((v) => +v.toFixed(3))).toEqual([0.1, 0.2, 0.1, 0.9, 0.3, 0.2]);
  });

  it('turns the mesh and its normals about the trunk as a heading turns', () => {
    const into: Gathered = { positions: [], normals: [], uvs: [] };
    plantMesh(oak, 0, 0, 1, Math.PI / 2, into);
    // The corner 1 m along x ends up 1 m along z; the normal facing -z ends up facing +x.
    expect(into.positions.slice(6).map((v) => +v.toFixed(6) || 0)).toEqual([0, 0, 1]);
    expect(into.normals.slice(0, 3).map((v) => +v.toFixed(6) || 0)).toEqual([1, 0, 0]);
  });
});
