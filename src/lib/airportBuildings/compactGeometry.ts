/**
 * Triangles with every corner written out, made small for the map: a corner shared by several
 * triangles is kept once and named by number, and each normal takes three bytes in place of
 * twelve. A wall's quad goes from six corners to four, an object's mesh to about half.
 */

export interface CompactGeometry {
  positions: Float32Array;
  /** Three signed bytes a corner, -127 to 127 for -1 to 1. */
  normals: Int8Array;
  uvs: Float32Array;
  /** Three corner numbers a triangle. */
  indices: Uint16Array | Uint32Array;
  /** Two numbers a corner that came with it, when the caller gave any. */
  anchors?: Float32Array;
}

/** The most corners two-byte numbers can name. */
const SHORT_INDEX_LIMIT = 65536;

/** One step of the hash a corner is looked up by. */
function mix(hash: number, word: number): number {
  const mixed = Math.imul(hash ^ word, 0x9e3779b1);
  return mixed ^ (mixed >>> 15);
}

const toByte = (value: number): number => Math.round(Math.max(-1, Math.min(1, value)) * 127);

/**
 * Joins corners that are the same to the bit in place and texture and to the byte in normal.
 * `positions` and `normals` hold three numbers a corner, `uvs` two. `anchors`, two numbers a
 * corner, ride along: corners that differ only there stay apart.
 */
export function compactGeometry(
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
  anchors?: Float32Array
): CompactGeometry {
  const corners = Math.floor(positions.length / 3);
  // A corner as seven whole numbers: the bits of its place and texture, its normal in bytes.
  const place = new Uint32Array(positions.buffer, positions.byteOffset, corners * 3);
  const texture = new Uint32Array(uvs.buffer, uvs.byteOffset, corners * 2);
  const anchor = anchors
    ? new Uint32Array(anchors.buffer, anchors.byteOffset, corners * 2)
    : new Uint32Array(0);
  const packed = new Int8Array(corners * 3);
  for (let i = 0; i < corners * 3; i++) packed[i] = toByte(normals[i] ?? 0);

  // Open addressing: each slot holds the number of a kept corner plus one, 0 when free.
  let slots = 1024;
  while (slots < corners * 2) slots *= 2;
  const table = new Uint32Array(slots);
  /** The first corner written out that each kept corner is. */
  const firstOf = new Uint32Array(corners);
  const indices = new Uint32Array(corners);
  let kept = 0;

  const same = (a: number, b: number): boolean =>
    place[3 * a] === place[3 * b] &&
    place[3 * a + 1] === place[3 * b + 1] &&
    place[3 * a + 2] === place[3 * b + 2] &&
    texture[2 * a] === texture[2 * b] &&
    texture[2 * a + 1] === texture[2 * b + 1] &&
    anchor[2 * a] === anchor[2 * b] &&
    anchor[2 * a + 1] === anchor[2 * b + 1] &&
    packed[3 * a] === packed[3 * b] &&
    packed[3 * a + 1] === packed[3 * b + 1] &&
    packed[3 * a + 2] === packed[3 * b + 2];

  for (let corner = 0; corner < corners; corner++) {
    let hash = mix(0, place[3 * corner] ?? 0);
    hash = mix(hash, place[3 * corner + 1] ?? 0);
    hash = mix(hash, place[3 * corner + 2] ?? 0);
    hash = mix(hash, texture[2 * corner] ?? 0);
    hash = mix(hash, texture[2 * corner + 1] ?? 0);
    hash = mix(
      hash,
      ((packed[3 * corner] ?? 0) << 16) ^
        ((packed[3 * corner + 1] ?? 0) << 8) ^
        (packed[3 * corner + 2] ?? 0)
    );
    let slot = (hash >>> 0) & (slots - 1);
    for (;;) {
      const held = table[slot] ?? 0;
      if (held === 0) {
        table[slot] = kept + 1;
        firstOf[kept] = corner;
        indices[corner] = kept++;
        break;
      }
      if (same(firstOf[held - 1] ?? 0, corner)) {
        indices[corner] = held - 1;
        break;
      }
      slot = (slot + 1) & (slots - 1);
    }
  }

  const out: CompactGeometry = {
    positions: new Float32Array(kept * 3),
    normals: new Int8Array(kept * 3),
    uvs: new Float32Array(kept * 2),
    indices: kept <= SHORT_INDEX_LIMIT ? Uint16Array.from(indices) : indices,
  };
  const keptAnchors = anchors ? new Float32Array(kept * 2) : null;
  if (keptAnchors) out.anchors = keptAnchors;
  for (let i = 0; i < kept; i++) {
    const from = firstOf[i] ?? 0;
    for (let k = 0; k < 3; k++) {
      out.positions[3 * i + k] = positions[3 * from + k] ?? 0;
      out.normals[3 * i + k] = packed[3 * from + k] ?? 0;
    }
    for (let k = 0; k < 2; k++) {
      out.uvs[2 * i + k] = uvs[2 * from + k] ?? 0;
      if (keptAnchors && anchors) keptAnchors[2 * i + k] = anchors[2 * from + k] ?? 0;
    }
  }
  return out;
}
