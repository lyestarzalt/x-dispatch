/**
 * A building from an X-Plane facade (`.fac`, the kind built of mesh segments): the file holds
 * the same building at several heights (its floors), each with pieces of wall (segments) and
 * the rows they may be laid in (a wall's spellings). An airport gives the outline, a height,
 * and which wall each side takes; this lays the pieces along each side and closes the top.
 *
 * A segment runs along -z from its start with the outside of the wall at +x, as an object
 * facing along its wall would: so a side is laid like an object at the side's bearing.
 */
import { ShapeUtils, Vector2 } from 'three';
import { toDegrees } from '@/lib/utils/geomath/sphere';
import type { Degrees, Meters } from '@/types/units';
import { turn } from './loadHangarScene';

/** One piece of wall: triangles as corner numbers into its own corners. */
export interface FacadeSegmentMesh {
  /** x, y, z for each corner. */
  positions: number[];
  normals: number[];
  /** Two numbers for each corner. */
  uvs: number[];
  indices: number[];
  /** How far it runs along the wall. */
  length: Meters;
  /** The objects that stand on this piece (a door, a jet bridge's tunnel), in its own frame. */
  attached: FacadeAttachment[];
}

/** An object a piece of wall carries: which of the facade's objects, where, and turned how. */
export interface FacadeAttachment {
  /** Its number in `FacadeBuilding.objects`. */
  object: number;
  x: Meters;
  y: Meters;
  z: Meters;
  /** Clockwise from the way the wall runs. */
  heading: Degrees;
}

/** An attached object where a building puts it, in the outline's metres. */
export interface PlacedAttachment {
  /** The object's file name as the facade writes it, beside the facade. */
  object: string;
  x: Meters;
  y: Meters;
  z: Meters;
  heading: Degrees;
}

export interface FacadeWallKind {
  name: string;
  /** Rows of segments, by their number in the floor. */
  spellings: number[][];
}

export interface FacadeFloor {
  /** Where its roofs lie, lowest first; the last is the height the floor answers to. */
  roofHeights: Meters[];
  segments: Map<number, FacadeSegmentMesh>;
  walls: FacadeWallKind[];
}

export interface FacadeBuilding {
  /** Texture names as the file writes them, beside the file. */
  wallTexture: string | null;
  wallLit: string | null;
  roofTexture: string | null;
  /** The ground one copy of the roof texture covers, east-west and north-south. */
  roofScale: [Meters, Meters];
  /** False for a facade that is walls alone (`NO_ROOF_MESH`). */
  hasRoof: boolean;
  /** False for a facade that is a roof alone (`NO_WALL_MESH`). */
  hasWalls: boolean;
  /** False for one that does not close (a fence). */
  ring: boolean;
  /** The objects its pieces may carry (`OBJ` lines), in the file's order. */
  objects: string[];
  floors: FacadeFloor[];
}

/** Triangles, three corners each, nothing shared: what a model part is made of. */
export interface TriangleSoup {
  positions: number[];
  normals: number[];
  uvs: number[];
}

const DEFAULT_ROOF_SCALE: Meters = 10;

/** Reads a mesh-segment facade. Null for the older kind, which has no floors. */
export function parseFacadeBuilding(text: string): FacadeBuilding | null {
  const building: FacadeBuilding = {
    wallTexture: null,
    wallLit: null,
    roofTexture: null,
    roofScale: [DEFAULT_ROOF_SCALE, DEFAULT_ROOF_SCALE],
    hasRoof: true,
    hasWalls: true,
    ring: true,
    objects: [],
    floors: [],
  };
  let inRoof = false;
  let floor: FacadeFloor | null = null;
  let wall: FacadeWallKind | null = null;
  let open: { id: number; meshes: number; mesh: FacadeSegmentMesh } | null = null;
  /** A curved twin of a segment: read past, the straight one is laid in its place. */
  let skipping = false;

  const finish = () => {
    if (open && floor) {
      const { mesh } = open;
      for (let i = 2; i < mesh.positions.length; i += 3) {
        mesh.length = Math.max(mesh.length, -(mesh.positions[i] ?? 0));
      }
      // A piece may be there only to carry an object: its length is then where that stands.
      for (const held of mesh.attached) mesh.length = Math.max(mesh.length, -held.z);
      if (mesh.length > 0 && (mesh.indices.length >= 3 || mesh.attached.length > 0)) {
        floor.segments.set(open.id, mesh);
      }
    }
    open = null;
  };
  const path = (tokens: string[], from: number) => tokens.slice(from).join(' ').replace(/\\/g, '/');

  for (const line of text.split(/\r\n|\r|\n/)) {
    const t = line.trim().split(/\s+/);
    const n = (i: number) => Number(t[i]);
    switch (t[0]) {
      case 'SHADER_WALL':
        inRoof = false;
        break;
      case 'SHADER_ROOF':
        inRoof = true;
        break;
      case 'TEXTURE':
        if (inRoof) building.roofTexture ??= path(t, 1);
        else building.wallTexture ??= path(t, 1);
        break;
      case 'TEXTURE_LIT':
        // Some files give a brightness before the name.
        if (!inRoof) building.wallLit ??= path(t, Number.isFinite(n(1)) && t.length > 2 ? 2 : 1);
        break;
      case 'ROOF_SCALE':
        if (n(1) > 0) building.roofScale = [n(1), n(2) > 0 ? n(2) : n(1)];
        break;
      case 'NO_ROOF_MESH':
        building.hasRoof = false;
        break;
      case 'NO_WALL_MESH':
        building.hasWalls = false;
        break;
      case 'RING':
        building.ring = n(1) !== 0;
        break;
      case 'FLOOR':
        finish();
        skipping = false;
        wall = null;
        floor = { roofHeights: [], segments: new Map(), walls: [] };
        building.floors.push(floor);
        break;
      case 'ROOF_HEIGHT':
        if (floor)
          for (let i = 1; i < t.length; i++)
            if (Number.isFinite(n(i))) floor.roofHeights.push(n(i));
        break;
      case 'SEGMENT':
        finish();
        skipping = false;
        open = {
          id: Number.isFinite(n(1)) ? n(1) : (floor?.segments.size ?? 0),
          meshes: 0,
          mesh: { positions: [], normals: [], uvs: [], indices: [], length: 0, attached: [] },
        };
        break;
      case 'SEGMENT_CURVED':
        finish();
        skipping = true;
        break;
      case 'MESH':
        if (open) open.meshes++;
        break;
      case 'VERTEX':
        // The first mesh is the one seen nearest; the others are for further off.
        if (!skipping && open?.meshes === 1) {
          open.mesh.positions.push(n(1), n(2), n(3));
          open.mesh.normals.push(n(4), n(5), n(6));
          open.mesh.uvs.push(n(7), n(8));
        }
        break;
      case 'IDX':
        if (!skipping && open?.meshes === 1) {
          for (let i = 1; i < t.length; i++) if (t[i] !== '') open.mesh.indices.push(n(i));
        }
        break;
      case 'OBJ':
        building.objects.push(path(t, 1));
        break;
      case 'ATTACH_GRADED':
      case 'ATTACH_DRAPED':
        if (!skipping && open && [1, 2, 3, 4, 5].every((i) => Number.isFinite(n(i)))) {
          open.mesh.attached.push({ object: n(1), x: n(2), y: n(3), z: n(4), heading: n(5) });
        }
        break;
      case 'WALL':
        finish();
        skipping = false;
        wall = { name: t[5] ?? '', spellings: [] };
        floor?.walls.push(wall);
        break;
      case 'SPELLING':
        wall?.spellings.push(
          t
            .slice(1)
            .filter((token) => token !== '')
            .map(Number)
        );
        break;
    }
  }
  finish();
  return building.floors.length > 0 ? building : null;
}

/** The floor whose top roof is nearest the height asked for. */
export function floorFor(building: FacadeBuilding, height: Meters): FacadeFloor | null {
  let best: FacadeFloor | null = null;
  let bestGap = Infinity;
  for (const floor of building.floors) {
    const top = floor.roofHeights[floor.roofHeights.length - 1];
    const gap = top === undefined ? Infinity : Math.abs(top - height);
    if (!best || gap < bestGap) {
      best = floor;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * How tall the facade stands when an airport asks for `height`: the top roof of the floor that
 * height picks, whatever was asked. An airport may ask for 0 and gets the lowest floor. The
 * height asked for a facade whose floors have no roof (a jet bridge's corridor).
 */
export function builtHeight(building: FacadeBuilding, height: Meters): Meters {
  const roofs = floorFor(building, height)?.roofHeights ?? [];
  return roofs[roofs.length - 1] ?? height;
}

/**
 * The row of segments for a side of a given length: the spelling nearest in length, or, for a
 * side longer than any, the longest repeated with one more to fill what is left. The row is
 * then stretched or squeezed to the side.
 */
export function spellFor(floor: FacadeFloor, wall: FacadeWallKind, length: Meters): number[] {
  const rows = wall.spellings
    .filter((row) => row.length > 0 && row.every((id) => floor.segments.has(id)))
    .map((row) => ({
      row,
      length: row.reduce((sum, id) => sum + (floor.segments.get(id)?.length ?? 0), 0),
    }));
  if (rows.length === 0) return [];
  const nearest = (target: Meters) =>
    rows.reduce((best, row) =>
      Math.abs(row.length - target) < Math.abs(best.length - target) ? row : best
    );
  const longest = rows.reduce((best, row) => (row.length > best.length ? row : best));
  const shortest = rows.reduce((best, row) => (row.length < best.length ? row : best));
  if (length <= longest.length) return nearest(length).row;
  const whole = Math.floor(length / longest.length);
  const left = length - whole * longest.length;
  const row = Array<number[]>(whole).fill(longest.row).flat();
  // Less than half the shortest row left over is taken up by stretching.
  return left > shortest.length / 2 ? [...row, ...nearest(left).row] : row;
}

/** A ring's area with its sign: above 0 when it runs counter-clockwise seen from above. */
function signedArea(ring: [Meters, Meters][]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    // z runs south, so north is -z.
    if (a && b) twice += a[0] * -b[1] - b[0] * -a[1];
  }
  return twice / 2;
}

/**
 * The walls and roof of a facade set on an outline. `outline` is the corners on the ground
 * (x east, z south, metres), not repeated at the end; `wallChoice` the wall each side takes
 * (the side that starts at the same corner), null to take the floor's first.
 */
export function buildFacade(
  building: FacadeBuilding,
  outline: [Meters, Meters][],
  wallChoice: (number | null)[],
  height: Meters
): { walls: TriangleSoup; roof: TriangleSoup; attached: PlacedAttachment[] } {
  const walls: TriangleSoup = { positions: [], normals: [], uvs: [] };
  const roof: TriangleSoup = { positions: [], normals: [], uvs: [] };
  const attached: PlacedAttachment[] = [];
  const floor = floorFor(building, height);
  if (!floor || outline.length < (building.ring ? 3 : 2)) return { walls, roof, attached };

  // X-Plane walks the outline counter-clockwise, the outside on its right.
  let ring = outline;
  let choice = wallChoice;
  if (building.ring && signedArea(outline) < 0) {
    const count = outline.length;
    ring = [...outline].reverse();
    // Reversed, side k is the old side that ended where it now starts.
    choice = ring.map((_, k) => wallChoice[(2 * count - 2 - k) % count] ?? null);
  }

  if (building.hasWalls) {
    const sides = building.ring ? ring.length : ring.length - 1;
    for (let side = 0; side < sides; side++) {
      const from = ring[side];
      const to = ring[(side + 1) % ring.length];
      if (!from || !to) continue;
      const dx = to[0] - from[0];
      const dz = to[1] - from[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const wall = floor.walls[choice[side] ?? 0] ?? floor.walls[0];
      if (!wall) continue;
      const row = spellFor(floor, wall, length);
      const rowLength = row.reduce((sum, id) => sum + (floor.segments.get(id)?.length ?? 0), 0);
      if (rowLength <= 0) continue;
      const stretch = length / rowLength;
      // An object's front, model -z, faces (sin h, -cos h) at heading h.
      const heading = toDegrees(Math.atan2(dx, -dz));
      let travelled = 0;
      for (const id of row) {
        const segment = floor.segments.get(id);
        if (!segment) continue;
        // The file's triangles are clockwise from the front, as in OBJ8; counter-clockwise
        // is what three.js draws, so two corners of each swap.
        for (let corner = 0; corner + 2 < segment.indices.length; corner += 3) {
          for (const index of [
            segment.indices[corner] ?? 0,
            segment.indices[corner + 2] ?? 0,
            segment.indices[corner + 1] ?? 0,
          ]) {
            const px = segment.positions[3 * index] ?? 0;
            const py = segment.positions[3 * index + 1] ?? 0;
            const pz = (segment.positions[3 * index + 2] ?? 0) * stretch - travelled;
            const [x, z] = turn(px, pz, heading);
            walls.positions.push(from[0] + x, py, from[1] + z);
            const [nx, nz] = turn(
              segment.normals[3 * index] ?? 0,
              segment.normals[3 * index + 2] ?? 0,
              heading
            );
            walls.normals.push(nx, segment.normals[3 * index + 1] ?? 0, nz);
            walls.uvs.push(segment.uvs[2 * index] ?? 0, segment.uvs[2 * index + 1] ?? 0);
          }
        }
        for (const held of segment.attached) {
          const object = building.objects[held.object];
          if (!object) continue;
          const [x, z] = turn(held.x, held.z * stretch - travelled, heading);
          attached.push({
            object,
            x: from[0] + x,
            y: held.y,
            z: from[1] + z,
            heading: heading + held.heading,
          });
        }
        travelled += segment.length * stretch;
      }
    }
  }

  if (building.hasRoof && building.ring && ring.length >= 3) {
    const contour = ring.map(([x, z]) => new Vector2(x, z));
    const faces = ShapeUtils.triangulateShape(contour, []);
    for (const roofHeight of floor.roofHeights) {
      for (const face of faces) {
        const corners = face.map((index) => ring[index]);
        const [a, b, c] = corners;
        if (!a || !b || !c) continue;
        // Wound so the face looks up: in x east, z south, that is clockwise on the page.
        const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
        for (const corner of up ? [a, b, c] : [a, c, b]) {
          roof.positions.push(corner[0], roofHeight, corner[1]);
          roof.normals.push(0, 1, 0);
          roof.uvs.push(corner[0] / building.roofScale[0], corner[1] / building.roofScale[1]);
        }
      }
    }
  }
  return { walls, roof, attached };
}
