/** A DXT file of the given size with a full mipmap chain; each level is filled with its index. */
export function ddsFixture(
  width: number,
  height: number,
  code: string,
  blockBytes: number
): Uint8Array {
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
