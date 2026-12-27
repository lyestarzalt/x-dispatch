/**
 * A small DSF built in memory for tests: the same atoms, pool encodings and commands a real
 * tile uses, with values the test chooses.
 */
function atom(name: string, ...contents: Buffer[]): Buffer {
  const body = Buffer.concat(contents);
  const header = Buffer.alloc(8);
  // A DSF writes the id's letters in reverse.
  header.write([...name].reverse().join(''), 0, 'ascii');
  header.writeUInt32LE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

function strings(values: string[]): Buffer {
  return Buffer.from(values.map((value) => `${value}\0`).join(''), 'latin1');
}

export interface FixturePlane {
  /** The values the plane stands for, each within [offset, offset + multiplier]. */
  values: number[];
  multiplier: number;
  offset: number;
  /** 0 raw, 1 differenced, 2 run-length, 3 both. */
  encoding: 0 | 1 | 2 | 3;
}

function planeBytes(plane: FixturePlane): Buffer {
  let raw = plane.values.map((value) =>
    plane.multiplier === 0 ? value : Math.round(((value - plane.offset) / plane.multiplier) * 65535)
  );
  if (plane.encoding & 1) {
    raw = raw.map((value, index) => (value - (index === 0 ? 0 : (raw[index - 1] ?? 0))) & 0xffff);
  }
  const bytes: number[] = [plane.encoding];
  const push16 = (value: number) => bytes.push(value & 0xff, value >> 8);
  if (plane.encoding & 2) {
    let i = 0;
    while (i < raw.length) {
      let run = 1;
      while (i + run < raw.length && raw[i + run] === raw[i] && run < 127) run++;
      if (run > 1) {
        bytes.push(0x80 | run);
        push16(raw[i] ?? 0);
      } else {
        bytes.push(1);
        push16(raw[i] ?? 0);
      }
      i += run;
    }
  } else {
    raw.forEach(push16);
  }
  return Buffer.from(bytes);
}

export function pool(planes: FixturePlane[]): { pool: Buffer; scale: Buffer } {
  const head = Buffer.alloc(5);
  head.writeUInt32LE(planes[0]?.values.length ?? 0, 0);
  head.writeUInt8(planes.length, 4);
  const scale = Buffer.alloc(8 * planes.length);
  planes.forEach((plane, index) => {
    scale.writeFloatLE(plane.multiplier, 8 * index);
    scale.writeFloatLE(plane.offset, 8 * index + 4);
  });
  return { pool: Buffer.concat([head, ...planes.map(planeBytes)]), scale };
}

export interface FixtureDsf {
  properties?: [string, string][];
  objects?: string[];
  polygons?: string[];
  pools?: { pool: Buffer; scale: Buffer }[];
  commands?: number[];
}

export function buildDsf(tile: FixtureDsf): Buffer {
  const header = Buffer.alloc(12);
  header.write('XPLNEDSF', 0, 'ascii');
  header.writeUInt32LE(1, 8);
  const pools = tile.pools ?? [];
  return Buffer.concat([
    header,
    atom('HEAD', atom('PROP', strings((tile.properties ?? []).flat()))),
    atom(
      'DEFN',
      atom('TERT', strings([])),
      atom('OBJT', strings(tile.objects ?? [])),
      atom('POLY', strings(tile.polygons ?? [])),
      atom('NETW', strings([]))
    ),
    atom(
      'GEOD',
      ...pools.map((entry) => atom('POOL', entry.pool)),
      ...pools.map((entry) => atom('SCAL', entry.scale))
    ),
    atom('CMDS', Buffer.from(tile.commands ?? [])),
    // The MD5 footer; no reader checks it.
    Buffer.alloc(16),
  ]);
}

/** A comment command that switches the airport: its place among the tile's airports, or -1. */
export function airportFilter(index: number): number[] {
  const payload = Buffer.alloc(6);
  payload.writeUInt16LE(1, 0);
  payload.writeInt32LE(index, 2);
  return [32, 6, ...payload];
}
