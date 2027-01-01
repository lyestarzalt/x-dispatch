/**
 * A DDS file stores its picture at full size followed by ever smaller copies (mipmaps). Dropping
 * the leading copies gives a smaller texture with no decoding: a 4096 px livery becomes 2048 px
 * and a quarter of the bytes.
 */

const MAGIC = 0x20534444; // 'DDS '
const HEADER_BYTES = 128;
const DX10_HEADER_BYTES = 20;
const OFF_HEIGHT = 12;
const OFF_WIDTH = 16;
const OFF_LINEAR_SIZE = 20;
const OFF_MIP_COUNT = 28;
const OFF_FOURCC = 84;
const OFF_CAPS2 = 112;
const OFF_DXGI_FORMAT = 128;
const CAPS2_CUBEMAP = 0x200;

function fourCC(text: string): number {
  return (
    text.charCodeAt(0) |
    (text.charCodeAt(1) << 8) |
    (text.charCodeAt(2) << 16) |
    (text.charCodeAt(3) << 24)
  );
}

const BLOCK_BYTES_BY_FOURCC = new Map<number, number>([
  [fourCC('DXT1'), 8],
  [fourCC('DXT3'), 16],
  [fourCC('DXT5'), 16],
  [fourCC('ATI2'), 16],
]);

/** DXGI formats: BC1 71/72, BC2 74/75, BC3 77/78, BC5 83/84, BC6H 95/96, BC7 98/99. */
const BLOCK_BYTES_BY_DXGI = new Map<number, number>([
  [71, 8],
  [72, 8],
  [74, 16],
  [75, 16],
  [77, 16],
  [78, 16],
  [83, 16],
  [84, 16],
  [95, 16],
  [96, 16],
  [98, 16],
  [99, 16],
]);

/** A DDS's long side in pixels, from its header; null for anything that is not a DDS. */
export function ddsLongSide(file: Uint8Array): number | null {
  if (file.byteLength < HEADER_BYTES) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return null;
  return Math.max(view.getUint32(OFF_WIDTH, true), view.getUint32(OFF_HEIGHT, true));
}

/**
 * The same DDS without the copies larger than `maxSize` pixels on their long side. Returned
 * unchanged when it is already small enough, has no smaller copy, or is not block-compressed.
 */
export function trimDdsToSize(file: Uint8Array, maxSize: number): Uint8Array {
  if (file.byteLength < HEADER_BYTES) return file;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return file;
  if (view.getUint32(OFF_CAPS2, true) & CAPS2_CUBEMAP) return file;

  const code = view.getUint32(OFF_FOURCC, true);
  const isDx10 = code === fourCC('DX10');
  if (isDx10 && file.byteLength < HEADER_BYTES + DX10_HEADER_BYTES) return file;
  const blockBytes = isDx10
    ? BLOCK_BYTES_BY_DXGI.get(view.getUint32(OFF_DXGI_FORMAT, true))
    : BLOCK_BYTES_BY_FOURCC.get(code);
  if (!blockBytes) return file;

  const levelBytes = (w: number, h: number) =>
    Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * blockBytes;

  let width = view.getUint32(OFF_WIDTH, true);
  let height = view.getUint32(OFF_HEIGHT, true);
  let mipCount = Math.max(1, view.getUint32(OFF_MIP_COUNT, true));
  const headerBytes = HEADER_BYTES + (isDx10 ? DX10_HEADER_BYTES : 0);
  let dataStart = headerBytes;
  while (mipCount > 1 && Math.max(width, height) > maxSize) {
    dataStart += levelBytes(width, height);
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    mipCount--;
  }
  if (dataStart === headerBytes || dataStart >= file.byteLength) return file;

  const out = new Uint8Array(headerBytes + file.byteLength - dataStart);
  out.set(file.subarray(0, headerBytes), 0);
  out.set(file.subarray(dataStart), headerBytes);
  const outView = new DataView(out.buffer);
  outView.setUint32(OFF_WIDTH, width, true);
  outView.setUint32(OFF_HEIGHT, height, true);
  outView.setUint32(OFF_MIP_COUNT, mipCount, true);
  outView.setUint32(OFF_LINEAR_SIZE, levelBytes(width, height), true);
  return out;
}

/** Colour DXT/BC formats, by the offset of the colour half within a block. */
const COLOUR_AT_BY_FOURCC = new Map<number, number>([
  [fourCC('DXT1'), 0],
  [fourCC('DXT3'), 8],
  [fourCC('DXT5'), 8],
]);
const COLOUR_AT_BY_DXGI = new Map<number, number>([
  [71, 0],
  [72, 0],
  [74, 8],
  [75, 8],
  [77, 8],
  [78, 8],
]);
/** The level averaged: the first no larger than this on its long side, already a blur of the whole. */
const MEAN_LEVEL_PX = 64;

const srgbToLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const from565 = (c: number): [number, number, number] => [
  srgbToLinear(((c >> 11) & 31) / 31),
  srgbToLinear(((c >> 5) & 63) / 63),
  srgbToLinear((c & 31) / 31),
];

/**
 * A DXT1, DXT3 or DXT5 texture's average colour, linear red, green and blue from 0 to 1: what
 * a surface painted with it reflects as a whole. Read from a small level, whose texels are each
 * already the average of many. Null for anything else (normal maps, BC7, a broken file).
 */
export function ddsMeanColor(file: Uint8Array): [number, number, number] | null {
  if (file.byteLength < HEADER_BYTES) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return null;
  const code = view.getUint32(OFF_FOURCC, true);
  const isDx10 = code === fourCC('DX10');
  if (isDx10 && file.byteLength < HEADER_BYTES + DX10_HEADER_BYTES) return null;
  const dxgi = isDx10 ? view.getUint32(OFF_DXGI_FORMAT, true) : 0;
  const colourAt = isDx10 ? COLOUR_AT_BY_DXGI.get(dxgi) : COLOUR_AT_BY_FOURCC.get(code);
  const blockBytes = isDx10 ? BLOCK_BYTES_BY_DXGI.get(dxgi) : BLOCK_BYTES_BY_FOURCC.get(code);
  if (colourAt === undefined || !blockBytes) return null;

  let width = view.getUint32(OFF_WIDTH, true);
  let height = view.getUint32(OFF_HEIGHT, true);
  let levels = Math.max(1, view.getUint32(OFF_MIP_COUNT, true));
  let at = HEADER_BYTES + (isDx10 ? DX10_HEADER_BYTES : 0);
  const blocksOf = (w: number, h: number) =>
    Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4));
  while (levels > 1 && Math.max(width, height) > MEAN_LEVEL_PX) {
    at += blocksOf(width, height) * blockBytes;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    levels--;
  }
  const blocks = blocksOf(width, height);
  if (at + blocks * blockBytes > file.byteLength) return null;

  const sum = [0, 0, 0];
  for (let block = 0; block < blocks; block++) {
    const offset = at + block * blockBytes + colourAt;
    const c0 = view.getUint16(offset, true);
    const c1 = view.getUint16(offset + 2, true);
    const picks = view.getUint32(offset + 4, true);
    const a = from565(c0);
    const b = from565(c1);
    // Only DXT1 has the three-colour mode, where the fourth pick is transparent black.
    const four = c0 > c1 || colourAt === 8;
    const palette = [
      a,
      b,
      four ? a.map((v, i) => (2 * v + b[i]!) / 3) : a.map((v, i) => (v + b[i]!) / 2),
      four ? a.map((v, i) => (v + 2 * b[i]!) / 3) : [0, 0, 0],
    ];
    for (let texel = 0; texel < 16; texel++) {
      const colour = palette[(picks >>> (2 * texel)) & 3]!;
      sum[0]! += colour[0]!;
      sum[1]! += colour[1]!;
      sum[2]! += colour[2]!;
    }
  }
  const texels = blocks * 16;
  return [sum[0]! / texels, sum[1]! / texels, sum[2]! / texels];
}

/** A picture as plain pixels: four bytes a pixel, red, green, blue and alpha, rows from the top. */
export interface DdsPixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}

const from565Bytes = (c: number): [number, number, number] => [
  Math.round((((c >> 11) & 31) * 255) / 31),
  Math.round((((c >> 5) & 63) * 255) / 63),
  Math.round(((c & 31) * 255) / 31),
];

/**
 * The colours of a DXT1, DXT3 or DXT5 texture as pixels, from its first level no larger than
 * `maxSize` on its long side, every pixel opaque: enough to hand a small ground texture to a
 * renderer that takes no compressed ones. Null for anything else, or a file cut short.
 */
export function ddsPixels(file: Uint8Array, maxSize: number): DdsPixels | null {
  if (file.byteLength < HEADER_BYTES) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return null;
  const code = view.getUint32(OFF_FOURCC, true);
  const isDx10 = code === fourCC('DX10');
  if (isDx10 && file.byteLength < HEADER_BYTES + DX10_HEADER_BYTES) return null;
  const dxgi = isDx10 ? view.getUint32(OFF_DXGI_FORMAT, true) : 0;
  const colourAt = isDx10 ? COLOUR_AT_BY_DXGI.get(dxgi) : COLOUR_AT_BY_FOURCC.get(code);
  const blockBytes = isDx10 ? BLOCK_BYTES_BY_DXGI.get(dxgi) : BLOCK_BYTES_BY_FOURCC.get(code);
  if (colourAt === undefined || !blockBytes) return null;

  let width = view.getUint32(OFF_WIDTH, true);
  let height = view.getUint32(OFF_HEIGHT, true);
  let levels = Math.max(1, view.getUint32(OFF_MIP_COUNT, true));
  let at = HEADER_BYTES + (isDx10 ? DX10_HEADER_BYTES : 0);
  const across = (size: number) => Math.max(1, Math.ceil(size / 4));
  while (levels > 1 && Math.max(width, height) > maxSize) {
    at += across(width) * across(height) * blockBytes;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    levels--;
  }
  if (Math.max(width, height) > maxSize) return null;
  if (at + across(width) * across(height) * blockBytes > file.byteLength) return null;

  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let blockY = 0; blockY < across(height); blockY++) {
    for (let blockX = 0; blockX < across(width); blockX++) {
      const offset = at + (blockY * across(width) + blockX) * blockBytes + colourAt;
      const c0 = view.getUint16(offset, true);
      const c1 = view.getUint16(offset + 2, true);
      const picks = view.getUint32(offset + 4, true);
      const a = from565Bytes(c0);
      const b = from565Bytes(c1);
      // Only DXT1 has the three-colour mode; its fourth pick, clear black, is drawn as black.
      const four = c0 > c1 || colourAt === 8;
      const palette = [
        a,
        b,
        four ? a.map((v, i) => (2 * v + b[i]!) / 3) : a.map((v, i) => (v + b[i]!) / 2),
        four ? a.map((v, i) => (v + 2 * b[i]!) / 3) : [0, 0, 0],
      ];
      for (let texel = 0; texel < 16; texel++) {
        const x = blockX * 4 + (texel & 3);
        const y = blockY * 4 + (texel >> 2);
        if (x >= width || y >= height) continue;
        const colour = palette[(picks >>> (2 * texel)) & 3]!;
        const to = (y * width + x) * 4;
        rgba[to] = Math.round(colour[0]!);
        rgba[to + 1] = Math.round(colour[1]!);
        rgba[to + 2] = Math.round(colour[2]!);
      }
    }
  }
  return { width, height, rgba };
}
