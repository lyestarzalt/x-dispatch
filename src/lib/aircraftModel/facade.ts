import { toDegrees } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters } from '@/types/units';
import type { AgpPlacement } from './agp';
import { type IndexedMesh, indexedMesh } from './forest3d';
import { turn } from './loadHangarScene';

/**
 * A fence from an X-Plane facade (`.fac`, the kind built of mesh segments): a segment runs
 * along -z from its start, carries objects at points along it (its posts), and a wall is
 * spelled as a row of segments: one to start, the same panel over and over, one to end.
 */
export interface FacadeSegment {
  mesh: IndexedMesh;
  /** How far it runs along the wall. */
  length: Meters;
  /** The objects it carries (`ATTACH_GRADED`, `ATTACH_DRAPED`), in the segment's own frame. */
  attached: AgpPlacement[];
}

export interface FacadeFence {
  /** The wall's texture, beside the file. */
  texture: string;
  start: FacadeSegment;
  panel: FacadeSegment;
  end: FacadeSegment;
}

/**
 * The first wall of a segment facade, as its longest spelling builds it: the first segment of
 * that spelling, the one it repeats most, the last. Null when there is no such wall, or a
 * segment it names is missing (curved segments are not read).
 */
export function parseFacadeFence(text: string): FacadeFence | null {
  let texture: string | null = null;
  let inWall = false;
  const objects: string[] = [];
  const segments = new Map<number, FacadeSegment>();
  const spellings: number[][] = [];
  let wallsSeen = 0;

  let open: {
    id: number;
    meshes: number;
    vertices: number[];
    indices: number[];
    attached: AgpPlacement[];
  } | null = null;
  const finish = () => {
    if (!open) return;
    const mesh = indexedMesh(open.vertices, open.indices);
    if (mesh) {
      let length = 0;
      for (let i = 2; i < mesh.positions.length; i += 3) {
        length = Math.max(length, -(mesh.positions[i] as number));
      }
      if (length > 0) segments.set(open.id, { mesh, length, attached: open.attached });
    }
    open = null;
  };

  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    const n = (i: number) => Number(t[i]);
    switch (t[0]) {
      case 'SHADER_WALL':
        inWall = true;
        break;
      case 'SHADER_ROOF':
        inWall = false;
        break;
      case 'TEXTURE':
        if (inWall && !texture) texture = t.slice(1).join(' ').replace(/\\/g, '/');
        break;
      case 'OBJ':
        objects.push((t[1] ?? '').replace(/\\/g, '/'));
        break;
      case 'SEGMENT':
        finish();
        open = { id: n(1), meshes: 0, vertices: [], indices: [], attached: [] };
        break;
      case 'SEGMENT_CURVED':
        finish();
        break;
      case 'MESH':
        if (open) open.meshes++;
        break;
      case 'VERTEX':
        // The first mesh is the one seen nearest; the others are for further off.
        if (open?.meshes === 1) for (let i = 1; i <= 8; i++) open.vertices.push(n(i));
        break;
      case 'IDX':
        if (open?.meshes === 1) for (let i = 1; i < t.length; i++) open.indices.push(n(i));
        break;
      case 'ATTACH_GRADED':
      case 'ATTACH_DRAPED': {
        const object = objects[n(1)];
        if (open && object && [2, 4, 5].every((i) => Number.isFinite(n(i)))) {
          open.attached.push({ object, x: n(2), z: n(4), heading: n(5), height: 0 });
        }
        break;
      }
      case 'WALL':
        finish();
        wallsSeen++;
        break;
      case 'SPELLING':
        if (wallsSeen === 1) spellings.push(t.slice(1).map(Number));
        break;
    }
  }
  finish();

  const longest = spellings.reduce<number[]>((best, s) => (s.length > best.length ? s : best), []);
  if (!texture || longest.length < 3) return null;
  const middle = longest.slice(1, -1);
  const counts = new Map<number, number>();
  for (const id of middle) counts.set(id, (counts.get(id) ?? 0) + 1);
  const panelId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const start = segments.get(longest[0] as number);
  const panel = panelId === undefined ? undefined : segments.get(panelId);
  const end = segments.get(longest[longest.length - 1] as number);
  if (!start || !panel || !end) return null;
  return { texture, start, panel, end };
}

/** A segment laid on the ground: its start here, running the way `heading` faces. */
export interface LaidSegment {
  segment: FacadeSegment;
  x: Meters;
  z: Meters;
  /** Clockwise from the way out of the door, as an object's heading. */
  heading: Degrees;
}

/**
 * A fence from `from` towards `to`: its start segment, as many panels as fit, its end segment,
 * and the posts they carry where they stand. It never runs past `to` (into a wall), so it may
 * stop short of it by up to a panel; a run shorter than the start and end is just those two.
 */
export function layFence(
  fence: FacadeFence,
  from: [Meters, Meters],
  to: [Meters, Meters]
): { laid: LaidSegment[]; attached: AgpPlacement[] } {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz);
  // An object's front, model -z, faces (sin h, -cos h) at heading h.
  const heading = toDegrees(Math.atan2(dx, -dz));
  const along = length > 0 ? [dx / length, dz / length] : [0, -1];
  const panels = Math.max(
    0,
    Math.floor((length - fence.start.length - fence.end.length) / fence.panel.length)
  );
  const row = [fence.start, ...Array<FacadeSegment>(panels).fill(fence.panel), fence.end];
  const laid: LaidSegment[] = [];
  const attached: AgpPlacement[] = [];
  let travelled = 0;
  for (const segment of row) {
    const x = from[0] + (along[0] as number) * travelled;
    const z = from[1] + (along[1] as number) * travelled;
    laid.push({ segment, x, z, heading });
    for (const post of segment.attached) {
      const [px, pz] = turn(post.x, post.z, heading);
      attached.push({ ...post, x: x + px, z: z + pz, heading: heading + post.heading });
    }
    travelled += segment.length;
  }
  return { laid, attached };
}
