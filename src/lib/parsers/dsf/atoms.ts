/**
 * The container every DSF section sits in: a four-letter id, a length that counts its own
 * eight bytes, then the contents, which may be more atoms.
 */

/**
 * An atom's id as `readUInt32LE` gives it. A DSF writes the four letters in reverse ("DAEH"
 * for HEAD), so reading the name big-endian gives the same number.
 */
export function atomId(name: string): number {
  return Buffer.from(name, 'ascii').readUInt32BE(0);
}

export interface DsfAtom {
  id: number;
  /** Where its contents start and end in the file. */
  start: number;
  end: number;
}

/** The atoms between two offsets; stops at the first one whose length makes no sense. */
export function atomsIn(buffer: Buffer, start: number, end: number): DsfAtom[] {
  const atoms: DsfAtom[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const length = buffer.readUInt32LE(offset + 4);
    if (length < 8 || offset + length > end) break;
    atoms.push({ id: buffer.readUInt32LE(offset), start: offset + 8, end: offset + length });
    offset += length;
  }
  return atoms;
}

/** A string table's entries: each ends with a zero byte. */
export function atomStrings(buffer: Buffer, atom: DsfAtom): string[] {
  const strings = buffer.toString('latin1', atom.start, atom.end).split('\0');
  // The last entry's own zero leaves an empty string behind.
  if (strings[strings.length - 1] === '') strings.pop();
  return strings;
}
