import { describe, expect, it } from 'vitest';
import { ddsMeanColor, ddsPixels, trimDdsToSize } from './dds';
import { ddsFixture as dds } from './ddsFixture';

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

/** One 4×4 picture of one block: two 565 end colours and the sixteen 2-bit picks. */
function oneBlock(code: string, c0: number, c1: number, picks: number): Uint8Array {
  const blockBytes = code === 'DXT1' ? 8 : 16;
  const file = dds(4, 4, code, blockBytes);
  const view = new DataView(file.buffer);
  view.setUint32(28, 1, true);
  const colourAt = 128 + blockBytes - 8;
  view.setUint16(colourAt, c0, true);
  view.setUint16(colourAt + 2, c1, true);
  view.setUint32(colourAt + 4, picks, true);
  return file.subarray(0, 128 + blockBytes);
}

describe('ddsMeanColor', () => {
  it('averages the texels in linear light', () => {
    const white = ddsMeanColor(oneBlock('DXT1', 0xffff, 0x0000, 0));
    expect(white?.[0]).toBeCloseTo(1, 6);
    expect(white?.[2]).toBeCloseTo(1, 6);
    // Half the texels white, half black (pick 1): half the light, not mid sRGB grey.
    const half = ddsMeanColor(oneBlock('DXT1', 0xffff, 0x0000, 0x55555555 & 0x0000ffff));
    expect(half?.[1]).toBeCloseTo(0.5, 6);
  });

  it('reads the colour half of a DXT5 block', () => {
    // Pure red end colour, every texel on it.
    const red = ddsMeanColor(oneBlock('DXT5', 0xf800, 0x0000, 0));
    expect(red?.[0]).toBeCloseTo(1, 6);
    expect(red?.[1]).toBeCloseTo(0, 6);
  });

  it('reads a small level of a large file, which is already the average', () => {
    expect(ddsMeanColor(dds(1024, 2048, 'DXT1', 8))).not.toBeNull();
  });

  it('gives null for what is not a block-compressed colour DDS', () => {
    expect(ddsMeanColor(new Uint8Array(16))).toBeNull();
    expect(ddsMeanColor(dds(64, 64, 'ATI2', 16))).toBeNull();
  });
});

describe('ddsPixels', () => {
  it('reads a block as opaque pixels, the first pick at the top left', () => {
    // Red and blue ends; the first texel picks blue, the rest red.
    const pixels = ddsPixels(oneBlock('DXT1', 0xf800, 0x001f, 1), 4);
    expect(pixels?.width).toBe(4);
    expect(pixels?.height).toBe(4);
    expect([...(pixels?.rgba.subarray(0, 8) ?? [])]).toEqual([0, 0, 255, 255, 255, 0, 0, 255]);
  });

  it('reads the colour half of a DXT5 block', () => {
    const pixels = ddsPixels(oneBlock('DXT5', 0x07e0, 0x0000, 0), 4);
    expect([...(pixels?.rgba.subarray(0, 4) ?? [])]).toEqual([0, 255, 0, 255]);
  });

  it('takes the first level that fits', () => {
    const pixels = ddsPixels(dds(1024, 512, 'DXT1', 8), 128);
    expect(pixels?.width).toBe(128);
    expect(pixels?.height).toBe(64);
    expect(pixels?.rgba.length).toBe(128 * 64 * 4);
  });

  it('is null for what it cannot read', () => {
    expect(ddsPixels(new Uint8Array(16), 128)).toBeNull();
    expect(ddsPixels(dds(64, 64, 'ATI2', 16), 128)).toBeNull();
    const single = dds(64, 64, 'DXT1', 8);
    new DataView(single.buffer).setUint32(28, 1, true);
    expect(ddsPixels(single, 16)).toBeNull();
  });
});
