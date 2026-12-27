/**
 * A building from an X-Plane facade of the older kind (`.fac` without floors): each wall is
 * one picture cut into columns (left, centre, right) and rows (bottom, middle, top). A side
 * takes its left columns, as many centres as fit, and its right columns; the height takes the
 * bottom rows, as many middles as fit, and the top rows. The grid is then fitted to the side.
 * X-Plane's city buildings and warehouses are of this kind, and airports place them too.
 *
 * The top rows stand upright here; X-Plane leans them in by `ROOF_SLOPE`.
 */
import { ShapeUtils, Vector2 } from 'three';
import type { Meters } from '@/types/units';
import type { TriangleSoup } from './facadeBuilding';

/** A strip of a wall's picture, as shares of its width or height (0 to 1). */
type Strip = [from: number, to: number];

export interface StripWall {
  /** The side lengths it is meant for. */
  minLength: Meters;
  maxLength: Meters;
  /** The ground the whole picture would cover, across and up. */
  scale: [Meters, Meters];
  left: Strip[];
  centre: Strip[];
  right: Strip[];
  bottom: Strip[];
  middle: Strip[];
  top: Strip[];
}

export interface StripFacade {
  wallTexture: string | null;
  /** The walls' night texture: their lit windows. */
  wallLit: string | null;
  roofTexture: string | null;
  /** False for one that does not close (a fence). */
  ring: boolean;
  walls: StripWall[];
  /** The part of the roof picture a roof shows: its two corners as shares of the picture. */
  roof: { from: [number, number]; to: [number, number] } | null;
}

/** Reads a facade of the older kind. Null when it has no wall to lay. */
export function parseFacadeStrips(text: string): StripFacade | null {
  const facade: StripFacade = {
    wallTexture: null,
    wallLit: null,
    roofTexture: null,
    ring: true,
    walls: [],
    roof: null,
  };
  let inRoof = false;
  let size: [number, number] = [1024, 1024];
  let wall: StripWall | null = null;
  const file = (tokens: string[], from: number) => tokens.slice(from).join(' ').replace(/\\/g, '/');

  for (const line of text.split(/\r\n|\r|\n/)) {
    const t = line.trim().split(/\s+/);
    const n = (i: number) => Number(t[i]);
    const across = (): Strip => [n(1) / size[0], n(2) / size[0]];
    const up = (): Strip => [n(1) / size[1], n(2) / size[1]];
    switch (t[0]) {
      case 'SHADER_WALL':
        inRoof = false;
        break;
      case 'SHADER_ROOF':
        inRoof = true;
        break;
      case 'TEXTURE':
        if (inRoof) facade.roofTexture ??= file(t, 1);
        else facade.wallTexture ??= file(t, 1);
        break;
      case 'TEXTURE_LIT':
        // Some files give a brightness before the name.
        if (!inRoof) facade.wallLit ??= file(t, Number.isFinite(n(1)) && t.length > 2 ? 2 : 1);
        break;
      case 'RING':
        facade.ring = n(1) !== 0;
        break;
      case 'TEX_SIZE':
        if (n(1) > 0 && n(2) > 0) size = [n(1), n(2)];
        break;
      case 'ROOF_SCALE':
        // Two corners of the roof's part of the picture, with its centre between them.
        if ([1, 2, 5, 6].every((i) => Number.isFinite(n(i)))) {
          facade.roof = {
            from: [n(1) / size[0], n(2) / size[1]],
            to: [n(5) / size[0], n(6) / size[1]],
          };
        }
        break;
      case 'WALL':
        wall = {
          minLength: n(1) || 0,
          maxLength: n(2) || Infinity,
          scale: [1, 1],
          left: [],
          centre: [],
          right: [],
          bottom: [],
          middle: [],
          top: [],
        };
        facade.walls.push(wall);
        break;
      case 'SCALE':
        if (wall && n(1) > 0 && n(2) > 0) wall.scale = [n(1), n(2)];
        break;
      case 'LEFT':
        wall?.left.push(across());
        break;
      case 'CENTER':
        wall?.centre.push(across());
        break;
      case 'RIGHT':
        wall?.right.push(across());
        break;
      case 'BOTTOM':
        wall?.bottom.push(up());
        break;
      case 'MIDDLE':
        wall?.middle.push(up());
        break;
      case 'TOP':
        wall?.top.push(up());
        break;
    }
  }
  facade.walls = facade.walls.filter(
    (kind) =>
      kind.left.length + kind.centre.length + kind.right.length > 0 &&
      kind.bottom.length + kind.middle.length + kind.top.length > 0
  );
  return facade.walls.length > 0 ? facade : null;
}

/**
 * The strips that cover `length`: the fixed ones at each end and as many of the repeating
 * ones between them as come nearest, each with where it starts and ends once all are fitted
 * to the length. `unit` is the length the whole picture would cover.
 */
export function fitStrips(
  first: Strip[],
  repeating: Strip[],
  last: Strip[],
  unit: Meters,
  length: Meters
): { strip: Strip; from: Meters; to: Meters }[] {
  const size = (strip: Strip) => Math.abs(strip[1] - strip[0]) * unit;
  const fixed = [...first, ...last].reduce((sum, strip) => sum + size(strip), 0);
  const between: Strip[] = [];
  let filled = fixed;
  for (let i = 0; repeating.length > 0 && i < 4096; i++) {
    const next = repeating[i % repeating.length];
    if (!next || size(next) <= 0) break;
    // Stop at whichever count leaves the row nearest the length.
    if (Math.abs(filled + size(next) - length) > Math.abs(filled - length)) break;
    between.push(next);
    filled += size(next);
  }
  const row = [...first, ...between, ...last];
  if (filled <= 0) return [];
  const fit = length / filled;
  let at = 0;
  return row.map((strip) => {
    const from = at;
    at += size(strip) * fit;
    return { strip, from, to: at };
  });
}

/** A ring's area with its sign: above 0 when it runs counter-clockwise seen from above (z south). */
function signedArea(ring: [Meters, Meters][]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a && b) sum += a[0] * b[1] - b[0] * a[1];
  }
  return -sum / 2;
}

/**
 * The walls and roof of an older-kind facade on an outline (metres, x east and z south), at a
 * height. `wallChoice` names the wall of each side as the airport chose it; a side without a
 * choice takes the first wall meant for its length.
 */
export function buildStripFacade(
  facade: StripFacade,
  outline: [Meters, Meters][],
  wallChoice: (number | null)[],
  height: Meters
): { walls: TriangleSoup; roof: TriangleSoup } {
  const walls: TriangleSoup = { positions: [], normals: [], uvs: [] };
  const roof: TriangleSoup = { positions: [], normals: [], uvs: [] };
  if (height <= 0 || outline.length < (facade.ring ? 3 : 2)) return { walls, roof };

  // X-Plane walks the outline counter-clockwise, the outside on its right.
  let ring = outline;
  let choice = wallChoice;
  if (facade.ring && signedArea(outline) < 0) {
    const count = outline.length;
    ring = [...outline].reverse();
    choice = ring.map((_, k) => wallChoice[(2 * count - 2 - k) % count] ?? null);
  }

  const sides = facade.ring ? ring.length : ring.length - 1;
  for (let side = 0; side < sides; side++) {
    const from = ring[side];
    const to = ring[(side + 1) % ring.length];
    if (!from || !to) continue;
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.05) continue;
    const chosen = choice[side];
    const wall =
      (chosen !== null && chosen !== undefined ? facade.walls[chosen] : undefined) ??
      facade.walls.find((kind) => length >= kind.minLength && length <= kind.maxLength) ??
      facade.walls[0];
    if (!wall) continue;
    const columns = fitStrips(wall.left, wall.centre, wall.right, wall.scale[0], length);
    const rows = fitStrips(wall.bottom, wall.middle, wall.top, wall.scale[1], height);
    // The outside is to the right of the way the side runs.
    const normal = [-dz / length, 0, dx / length] as const;
    for (const column of columns) {
      const ax = from[0] + (dx * column.from) / length;
      const az = from[1] + (dz * column.from) / length;
      const bx = from[0] + (dx * column.to) / length;
      const bz = from[1] + (dz * column.to) / length;
      for (const row of rows) {
        const [s0, s1] = column.strip;
        const [t0, t1] = row.strip;
        // Counter-clockwise seen from outside, where the side runs left to right.
        const corners = [
          [ax, row.from, az, s0, t0],
          [bx, row.from, bz, s1, t0],
          [bx, row.to, bz, s1, t1],
          [ax, row.from, az, s0, t0],
          [bx, row.to, bz, s1, t1],
          [ax, row.to, az, s0, t1],
        ] as const;
        for (const [x, y, z, s, t] of corners) {
          walls.positions.push(x, y, z);
          walls.normals.push(...normal);
          walls.uvs.push(s, t);
        }
      }
    }
  }

  if (facade.ring && ring.length >= 3) {
    const xs = ring.map((corner) => corner[0]);
    const zs = ring.map((corner) => corner[1]);
    const minX = Math.min(...xs);
    const minZ = Math.min(...zs);
    const spanX = Math.max(...xs) - minX || 1;
    const spanZ = Math.max(...zs) - minZ || 1;
    const part = facade.roof ?? { from: [0, 0], to: [1, 1] };
    const faces = ShapeUtils.triangulateShape(
      ring.map(([x, z]) => new Vector2(x, z)),
      []
    );
    for (const face of faces) {
      const [a, b, c] = face.map((index) => ring[index]);
      if (!a || !b || !c) continue;
      // Wound so the face looks up.
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
      for (const corner of up ? [a, b, c] : [a, c, b]) {
        roof.positions.push(corner[0], height, corner[1]);
        roof.normals.push(0, 1, 0);
        // The roof's part of the picture is laid once over the building, north at its top.
        roof.uvs.push(
          part.from[0] + ((corner[0] - minX) / spanX) * (part.to[0] - part.from[0]),
          part.to[1] - ((corner[1] - minZ) / spanZ) * (part.to[1] - part.from[1])
        );
      }
    }
  }
  return { walls, roof };
}
