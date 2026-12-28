/**
 * Where a DSF tile puts things: every object (position and heading) and every polygon
 * (facade, forest, line, draped polygon) with its corners, each with the airport it belongs
 * to when the tile says so. Written from Laminar's DSF specification; the terrain mesh and
 * the road network are stepped over, not read.
 */
import type { Degrees, TrueDegrees } from '@/types/units';
import { type DsfAtom, atomId, atomStrings, atomsIn } from './atoms';

const DSF_MAGIC = 'XPLNEDSF';
const HEADER_BYTES = 12;
/** The MD5 that ends the file. */
const FOOTER_BYTES = 16;

const ATOM_HEAD = atomId('HEAD');
const ATOM_PROP = atomId('PROP');
const ATOM_DEFN = atomId('DEFN');
const ATOM_OBJT = atomId('OBJT');
const ATOM_POLY = atomId('POLY');
const ATOM_GEOD = atomId('GEOD');
const ATOM_POOL = atomId('POOL');
const ATOM_SCAL = atomId('SCAL');
const ATOM_CMDS = atomId('CMDS');

/** A property that names one airport of the tile; a comment command then picks one by its place. */
const AIRPORT_PROPERTY = 'sim/filter/aptid';
/** Comment payloads start with their kind; this one switches the airport that follows. */
const COMMENT_AIRPORT_FILTER = 1;

export interface DsfObjectPlacement {
  /** The object's place in `objectNames`. */
  definition: number;
  longitude: Degrees;
  latitude: Degrees;
  /** Clockwise from true north, [0, 360). */
  heading: TrueDegrees;
  /** The airport the tile files it under; null when the tile does not say. */
  airport: string | null;
}

export interface DsfPolygonPlacement {
  /** The polygon's place in `polygonNames`. */
  definition: number;
  /** What it means depends on the kind: a facade's height in metres, a line's open or closed. */
  param: number;
  /**
   * The outline, then any holes. A corner is its coordinate planes in the tile's order:
   * longitude, latitude, then whatever the kind adds (a facade's wall, a curve's control point).
   */
  windings: number[][][];
  airport: string | null;
}

export interface DsfPlacements {
  objectNames: string[];
  polygonNames: string[];
  objects: DsfObjectPlacement[];
  polygons: DsfPolygonPlacement[];
}

/** The airports a tile names, in the order its comment commands count them. */
function airportIds(buffer: Buffer, head: DsfAtom | undefined): string[] {
  if (!head) return [];
  const prop = atomsIn(buffer, head.start, head.end).find((atom) => atom.id === ATOM_PROP);
  if (!prop) return [];
  const strings = atomStrings(buffer, prop);
  const ids: string[] = [];
  for (let i = 0; i + 1 < strings.length; i += 2) {
    if (strings[i] === AIRPORT_PROPERTY) ids.push(strings[i + 1] ?? '');
  }
  return ids;
}

/**
 * One 16-bit point pool as its planes: the table is stored plane by plane, each plane raw,
 * run-length encoded, stored as differences from the value before, or both.
 */
function readPool(buffer: Buffer, atom: DsfAtom): Uint16Array[] | null {
  if (atom.end - atom.start < 5) return null;
  const count = buffer.readUInt32LE(atom.start);
  const planeCount = buffer.readUInt8(atom.start + 4);
  let offset = atom.start + 5;
  const planes: Uint16Array[] = [];
  for (let plane = 0; plane < planeCount; plane++) {
    if (offset >= atom.end) return null;
    const encoding = buffer.readUInt8(offset++);
    const runLength = (encoding & 2) !== 0;
    const differenced = (encoding & 1) !== 0;
    const values = new Uint16Array(count);
    let filled = 0;
    if (runLength) {
      while (filled < count) {
        if (offset >= atom.end) return null;
        const marker = buffer.readUInt8(offset++);
        const length = marker & 0x7f;
        if (marker & 0x80) {
          if (offset + 2 > atom.end) return null;
          const value = buffer.readUInt16LE(offset);
          offset += 2;
          values.fill(value, filled, Math.min(count, filled + length));
          filled += length;
        } else {
          if (offset + 2 * length > atom.end) return null;
          for (let i = 0; i < length && filled < count; i++) {
            values[filled++] = buffer.readUInt16LE(offset + 2 * i);
          }
          offset += 2 * length;
        }
        // A zero-length run would never end the plane.
        if (length === 0) return null;
      }
    } else {
      if (offset + 2 * count > atom.end) return null;
      for (let i = 0; i < count; i++) values[i] = buffer.readUInt16LE(offset + 2 * i);
      offset += 2 * count;
    }
    if (differenced) {
      let previous = 0;
      for (let i = 0; i < count; i++) {
        // Uint16Array wraps the sum, as the format does.
        previous = (previous + (values[i] ?? 0)) & 0xffff;
        values[i] = previous;
      }
    }
    planes.push(values);
  }
  return planes;
}

interface ScaledPool {
  planes: Uint16Array[];
  /** A multiplier and an offset per plane. */
  scale: Float32Array;
}

/** A pool's raw value as the number it stands for: its plane's range is spread over 16 bits. */
function scaled(pool: ScaledPool, plane: number, index: number): number {
  const raw = pool.planes[plane]?.[index] ?? 0;
  const multiplier = pool.scale[2 * plane] ?? 0;
  const offset = pool.scale[2 * plane + 1] ?? 0;
  // A plane without a range (multiplier 0) holds its values as they are.
  return multiplier === 0 ? raw : (raw / 65535) * multiplier + offset;
}

function readPools(buffer: Buffer, geod: DsfAtom | undefined): ScaledPool[] {
  if (!geod) return [];
  const atoms = atomsIn(buffer, geod.start, geod.end);
  const scales = atoms
    .filter((atom) => atom.id === ATOM_SCAL)
    .map((atom) => {
      const scale = new Float32Array(Math.floor((atom.end - atom.start) / 4));
      for (let i = 0; i < scale.length; i++) scale[i] = buffer.readFloatLE(atom.start + 4 * i);
      return scale;
    });
  // The nth SCAL scales the nth POOL; a pool that cannot be read keeps its place, empty.
  return atoms
    .filter((atom) => atom.id === ATOM_POOL)
    .map((atom, index) => ({
      planes: readPool(buffer, atom) ?? [],
      scale: scales[index] ?? new Float32Array(0),
    }));
}

/**
 * Everything a DSF places, from its bytes (already decompressed). Null for a file that is not
 * a DSF, or whose commands cannot be followed to the end: a command this reader does not know
 * has no length to step over, so nothing after it can be trusted.
 */
export function parseDsfPlacements(buffer: Buffer): DsfPlacements | null {
  if (buffer.length < HEADER_BYTES + FOOTER_BYTES) return null;
  if (buffer.toString('ascii', 0, 8) !== DSF_MAGIC) return null;
  const top = atomsIn(buffer, HEADER_BYTES, buffer.length - FOOTER_BYTES);
  const airports = airportIds(
    buffer,
    top.find((atom) => atom.id === ATOM_HEAD)
  );
  const pools = readPools(
    buffer,
    top.find((atom) => atom.id === ATOM_GEOD)
  );
  const defn = top.find((atom) => atom.id === ATOM_DEFN);
  const tables = defn ? atomsIn(buffer, defn.start, defn.end) : [];
  const table = (id: number): string[] => {
    const atom = tables.find((candidate) => candidate.id === id);
    return atom ? atomStrings(buffer, atom) : [];
  };
  const placements: DsfPlacements = {
    objectNames: table(ATOM_OBJT),
    polygonNames: table(ATOM_POLY),
    objects: [],
    polygons: [],
  };
  const commands = top.find((atom) => atom.id === ATOM_CMDS);
  if (!commands) return placements;

  let offset = commands.start;
  const end = commands.end;
  let pool: ScaledPool | undefined;
  let definition = 0;
  let airport: string | null = null;
  let broken = false;

  const u8 = (): number => {
    if (offset + 1 > end) {
      broken = true;
      return 0;
    }
    return buffer.readUInt8(offset++);
  };
  const u16 = (): number => {
    if (offset + 2 > end) {
      broken = true;
      return 0;
    }
    offset += 2;
    return buffer.readUInt16LE(offset - 2);
  };
  const u32 = (): number => {
    if (offset + 4 > end) {
      broken = true;
      return 0;
    }
    offset += 4;
    return buffer.readUInt32LE(offset - 4);
  };
  const skip = (bytes: number): void => {
    offset += bytes;
    if (offset > end) broken = true;
  };

  const addObject = (index: number): void => {
    if (!pool || pool.planes.length < 3 || index >= (pool.planes[0]?.length ?? 0)) return;
    placements.objects.push({
      definition,
      longitude: scaled(pool, 0, index),
      latitude: scaled(pool, 1, index),
      heading: scaled(pool, 2, index),
      airport,
    });
  };
  const corner = (index: number): number[] | null => {
    if (!pool || pool.planes.length < 2 || index >= (pool.planes[0]?.length ?? 0)) return null;
    const current = pool;
    return current.planes.map((_, plane) => scaled(current, plane, index));
  };
  const winding = (indices: Iterable<number>): number[][] => {
    const corners: number[][] = [];
    for (const index of indices) {
      const point = corner(index);
      if (point) corners.push(point);
    }
    return corners;
  };
  const addPolygon = (param: number, windings: number[][][]): void => {
    if (windings.every((ring) => ring.length === 0)) return;
    placements.polygons.push({ definition, param, windings, airport });
  };
  const listed = (count: number): number[] => {
    const indices: number[] = [];
    for (let i = 0; i < count; i++) indices.push(u16());
    return indices;
  };
  function* range(first: number, afterLast: number): Generator<number> {
    for (let index = first; index < afterLast; index++) yield index;
  }
  /** A comment may carry a switch: the airport the placements after it belong to. */
  const comment = (length: number): void => {
    if (offset + length > end) {
      broken = true;
      return;
    }
    if (length >= 6 && buffer.readUInt16LE(offset) === COMMENT_AIRPORT_FILTER) {
      const index = buffer.readInt32LE(offset + 2);
      airport = index < 0 ? null : (airports[index] ?? null);
    }
    offset += length;
  };

  while (offset < end && !broken) {
    const command = u8();
    switch (command) {
      case 1:
        pool = pools[u16()];
        break;
      case 2:
        skip(4);
        break;
      case 3:
        definition = u8();
        break;
      case 4:
        definition = u16();
        break;
      case 5:
        definition = u32();
        break;
      case 6:
        skip(1);
        break;
      case 7:
        addObject(u16());
        break;
      case 8: {
        const first = u16();
        const afterLast = u16();
        for (const index of range(first, afterLast)) addObject(index);
        break;
      }
      case 9:
        skip(2 * u8());
        break;
      case 10:
        skip(4);
        break;
      case 11:
        skip(4 * u8());
        break;
      case 12: {
        const param = u16();
        addPolygon(param, [winding(listed(u8()))]);
        break;
      }
      case 13: {
        const param = u16();
        const first = u16();
        addPolygon(param, [winding(range(first, u16()))]);
        break;
      }
      case 14: {
        const param = u16();
        const count = u8();
        const windings: number[][][] = [];
        for (let i = 0; i < count && !broken; i++) windings.push(winding(listed(u8())));
        addPolygon(param, windings);
        break;
      }
      case 15: {
        const param = u16();
        // One more index than windings: each winding runs from its index to the next.
        const bounds = listed(u8() + 1);
        const windings: number[][][] = [];
        for (let i = 0; i + 1 < bounds.length; i++) {
          windings.push(winding(range(bounds[i] ?? 0, bounds[i + 1] ?? 0)));
        }
        addPolygon(param, windings);
        break;
      }
      case 16:
        break;
      case 17:
        skip(1);
        break;
      case 18:
        skip(9);
        break;
      case 23:
      case 26:
      case 29:
        skip(2 * u8());
        break;
      case 24:
      case 27:
      case 30:
        skip(4 * u8());
        break;
      case 25:
      case 28:
      case 31:
        skip(4);
        break;
      case 32:
        comment(u8());
        break;
      case 33:
        comment(u16());
        break;
      case 34:
        comment(u32());
        break;
      default:
        broken = true;
    }
  }
  return broken ? null : placements;
}
