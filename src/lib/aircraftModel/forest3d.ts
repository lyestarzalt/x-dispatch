import type { Meters } from '@/types/units';

/**
 * X-Plane 12's forests (`1200 forests`) carry each plant as a real 3D mesh, in metres, on one
 * texture shared by every forest: trees, shrubs, grass tufts and weeds alike.
 */

/**
 * One mesh of a forest or a facade, its corners indexed as the file gives them (`VERTEX` x y z,
 * normal, u v; `IDX`).
 */
export interface IndexedMesh {
  /** x, y up, z, in metres from the foot of the trunk or the start of the segment. */
  positions: Float32Array;
  normals: Float32Array;
  /** v up from the bottom of the texture, as OBJ8. */
  uvs: Float32Array;
  /** Three per triangle, clockwise from the front as in OBJ8. */
  indices: Uint32Array;
}

/**
 * A mesh from its `VERTEX` numbers, eight a corner, and its `IDX` numbers. Null when it has no
 * whole triangle, a number that is not one, or an index past its corners.
 */
export function indexedMesh(vertices: number[], indexList: number[]): IndexedMesh | null {
  const count = Math.floor(vertices.length / 8);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const v = vertices.slice(i * 8, i * 8 + 8);
    positions.set(v.slice(0, 3), i * 3);
    normals.set(v.slice(3, 6), i * 3);
    uvs.set(v.slice(6, 8), i * 2);
  }
  const whole = indexList.length - (indexList.length % 3);
  const indices = Uint32Array.from(indexList.slice(0, whole));
  const sound = positions.every(Number.isFinite) && uvs.every(Number.isFinite);
  return count > 0 && whole > 0 && sound && indices.every((i) => i < count)
    ? { positions, normals, uvs, indices }
    : null;
}

/**
 * A plant the forest grows (a `TREE` or `TREE2` line) and the meshes that draw it, nearest
 * first. Its meshes are modelled at `minHeight` and drawn up to `maxHeight`.
 */
export interface ForestPlant {
  name: string;
  meshes: string[];
  /** How often it is picked against the others. */
  share: number;
  minHeight: Meters;
  maxHeight: Meters;
}

export interface Forest3D {
  /** The `SHADER_3D` texture, beside the file. */
  texture: string;
  meshes: Map<string, IndexedMesh>;
  plants: ForestPlant[];
}

/**
 * The 3D plants of an X-Plane 12 forest file. Null when it has no `SHADER_3D` texture or no
 * plant whose mesh is in the file.
 */
export function parseForest3D(text: string): Forest3D | null {
  let texture: string | null = null;
  let inShader3D = false;
  const meshes = new Map<string, IndexedMesh>();
  const plants: ForestPlant[] = [];

  let mesh: { name: string; vertices: number[]; indices: number[] } | null = null;
  const finish = () => {
    const built = mesh && indexedMesh(mesh.vertices, mesh.indices);
    if (mesh && built) meshes.set(mesh.name, built);
    mesh = null;
  };

  let plant: ForestPlant | null = null;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    switch (t[0]) {
      case 'SHADER_2D':
        inShader3D = false;
        break;
      case 'SHADER_3D':
        inShader3D = true;
        break;
      case 'TEXTURE':
        if (inShader3D && !texture) texture = t.slice(1).join(' ').replace(/\\/g, '/');
        break;
      case 'MESH':
        finish();
        mesh = { name: t[1] ?? '', vertices: [], indices: [] };
        break;
      case 'VERTEX':
        if (mesh) for (let i = 1; i <= 8; i++) mesh.vertices.push(Number(t[i]));
        break;
      case 'IDX':
        if (mesh) for (let i = 1; i < t.length; i++) mesh.indices.push(Number(t[i]));
        break;
      case 'TREE':
      case 'TREE2': {
        finish();
        // TREE: s t w h offset share min max ...; TREE2 adds a nominal height and a distance.
        const share = Number(t[6]);
        const minHeight = Number(t[7]);
        const maxHeight = Number(t[8]);
        const name = t[t[0] === 'TREE' ? 11 : 13] ?? '';
        plant =
          share > 0 && minHeight > 0 && maxHeight >= minHeight
            ? { name, meshes: [], share, minHeight, maxHeight }
            : null;
        if (plant) plants.push(plant);
        break;
      }
      case 'MESH_3D':
        if (plant && t[1]) plant.meshes.push(t[1]);
        break;
      case 'GROUP':
        finish();
        plant = null;
        break;
    }
  }
  finish();
  const grown = plants
    .map((p) => ({ ...p, meshes: p.meshes.filter((name) => meshes.has(name)) }))
    .filter((p) => p.meshes.length > 0);
  if (!texture || grown.length === 0) return null;
  return { texture, meshes, plants: grown };
}

/** Triangles gathered for one part, three numbers a corner (two for texture coordinates). */
export interface Gathered {
  positions: number[];
  normals: number[];
  uvs: number[];
}

/** OBJ8 and forests wind clockwise, three.js counter-clockwise: two corners swap. */
const CORNER_ORDER = [0, 2, 1] as const;

/**
 * Adds a mesh standing at (`x`, `z`), `scale` times its modelled size and turned by `turned`
 * radians about its trunk (clockwise seen from above, as a heading), as plain triangles.
 */
export function plantMesh(
  mesh: IndexedMesh,
  x: Meters,
  z: Meters,
  scale: number,
  turned: number,
  into: Gathered
): void {
  const cos = Math.cos(turned);
  const sin = Math.sin(turned);
  const { positions, normals, uvs, indices } = mesh;
  for (let tri = 0; tri < indices.length; tri += 3) {
    for (const k of CORNER_ORDER) {
      const i = indices[tri + k] as number;
      const px = (positions[i * 3] as number) * scale;
      const pz = (positions[i * 3 + 2] as number) * scale;
      into.positions.push(
        x + px * cos - pz * sin,
        (positions[i * 3 + 1] as number) * scale,
        z + px * sin + pz * cos
      );
      const nx = normals[i * 3] as number;
      const nz = normals[i * 3 + 2] as number;
      into.normals.push(nx * cos - nz * sin, normals[i * 3 + 1] as number, nx * sin + nz * cos);
      into.uvs.push(uvs[i * 2] as number, uvs[i * 2 + 1] as number);
    }
  }
}
