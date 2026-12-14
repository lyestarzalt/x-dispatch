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
