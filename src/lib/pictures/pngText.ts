const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** The header chunk is the first of every PNG and always this long: length, type, 13 bytes, CRC. */
const HEADER_END = SIGNATURE.length + 4 + 4 + 13 + 4;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The checksum a PNG chunk ends with (CRC-32, as in zlib). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One `iTXt` chunk: a keyword and its text, in UTF-8 and not compressed. */
function textChunk(keyword: string, text: string): Uint8Array {
  const encoder = new TextEncoder();
  // Keyword, a zero, no compression (two zeros), no language, no translated keyword, the text.
  const data = Uint8Array.from([
    ...encoder.encode(keyword),
    0,
    0,
    0,
    0,
    0,
    ...encoder.encode(text),
  ]);
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(encoder.encode('iTXt'), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

/**
 * A PNG with text added to it, as any picture viewer's "info" panel reads it: one `iTXt` chunk
 * per entry, right after the header. Keywords are Latin-1, 1 to 79 characters (the PNG standard
 * names `Title`, `Description`, `Software`, `Creation Time` among others); an entry with an empty
 * text is left out. A file that is not a PNG is given back as it came.
 */
export function addPngText(
  png: Uint8Array<ArrayBuffer>,
  entries: Record<string, string>
): Uint8Array<ArrayBuffer> {
  if (png.length < HEADER_END || SIGNATURE.some((byte, i) => png[i] !== byte)) return png;
  const chunks = Object.entries(entries)
    .filter(([keyword, text]) => keyword.length > 0 && keyword.length < 80 && text.length > 0)
    .map(([keyword, text]) => textChunk(keyword, text));
  const added = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(png.length + added);
  out.set(png.subarray(0, HEADER_END), 0);
  let at = HEADER_END;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  out.set(png.subarray(HEADER_END), at);
  return out;
}

/** The text a PNG carries in its `iTXt` chunks, by keyword. */
export function readPngText(png: Uint8Array): Record<string, string> {
  const found: Record<string, string> = {};
  if (SIGNATURE.some((byte, i) => png[i] !== byte)) return found;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const decoder = new TextDecoder();
  let at = SIGNATURE.length;
  while (at + 12 <= png.length) {
    const length = view.getUint32(at);
    const type = decoder.decode(png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    if (type === 'iTXt') {
      const keywordEnd = data.indexOf(0);
      // Past the keyword: its zero, two compression bytes, then language and translated keyword.
      const languageEnd = data.indexOf(0, keywordEnd + 3);
      const translatedEnd = data.indexOf(0, languageEnd + 1);
      found[decoder.decode(data.subarray(0, keywordEnd))] = decoder.decode(
        data.subarray(translatedEnd + 1)
      );
    }
    at += 12 + length;
  }
  return found;
}
