import { describe, expect, it } from 'vitest';
import { trimDdsToSize } from './dds';

/** A DXT file of the given size with a full mipmap chain; each level is filled with its index. */
function dds(width: number, height: number, code: string, blockBytes: number): Uint8Array {
  const levels: Uint8Array[] = [];
  for (let w = width, h = height, i = 0; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1), i++) {
    levels.push(new Uint8Array(Math.ceil(w / 4) * Math.ceil(h / 4) * blockBytes).fill(i + 1));
    if (w === 1 && h === 1) break;
  }
  const file = new Uint8Array(128 + levels.reduce((sum, l) => sum + l.length, 0));
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x20534444, true);
  view.setUint32(4, 124, true);
  view.setUint32(12, height, true);
  view.setUint32(16, width, true);
  view.setUint32(28, levels.length, true);
  for (let i = 0; i < 4; i++) file[84 + i] = code.charCodeAt(i);
  let at = 128;
  for (const level of levels) {
    file.set(level, at);
    at += level.length;
  }
  return file;
}

const u32 = (file: Uint8Array, offset: number) =>
  new DataView(file.buffer, file.byteOffset).getUint32(offset, true);

describe('trimDdsToSize', () => {
  it('drops the levels above the limit and rewrites the size and level count', () => {
    const full = dds(64, 32, 'DXT5', 16);
    const out = trimDdsToSize(full, 16);
    expect([u32(out, 16), u32(out, 12)]).toEqual([16, 8]);
    expect(u32(out, 28)).toBe(u32(full, 28) - 2);
    // 64x32 and 32x16 are gone: 16x8 blocks + 8x4 blocks, 16 bytes each.
    expect(full.length - out.length).toBe((16 * 8 + 8 * 4) * 16);
    // The data now starts with the third level.
    expect(out[128]).toBe(3);
    expect(out[out.length - 1]).toBe(full[full.length - 1]);
  });

  it('counts 8 bytes a block for DXT1', () => {
    const full = dds(32, 32, 'DXT1', 8);
    expect(full.length - trimDdsToSize(full, 16).length).toBe(8 * 8 * 8);
  });

  it('returns the same bytes when the picture already fits', () => {
    const full = dds(16, 16, 'DXT5', 16);
    expect(trimDdsToSize(full, 16)).toBe(full);
  });

  it('leaves alone what it cannot measure', () => {
    const uncompressed = dds(64, 64, '\0\0\0\0', 16);
    expect(trimDdsToSize(uncompressed, 16)).toBe(uncompressed);
    const notDds = new Uint8Array(200).fill(7);
    expect(trimDdsToSize(notDds, 16)).toBe(notDds);
    const single = dds(64, 64, 'DXT5', 16);
    new DataView(single.buffer).setUint32(28, 1, true);
    expect(trimDdsToSize(single, 16)).toBe(single);
  });
});
