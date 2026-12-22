import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { crc32 } from '@/lib/pictures/pngText';
import { extractZip } from './zipExtractor';

/** A zip of uncompressed files, written by hand: no zip writer is a dependency. */
function storedZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = Buffer.from(text, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe('extractZip', () => {
  let dir: string;
  let archivePath: string;
  let targetDir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-zip-'));
    archivePath = path.join(dir, 'addon.zip');
    targetDir = path.join(dir, 'out');
    fs.mkdirSync(targetDir);
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('extracts every file of the archive', async () => {
    fs.writeFileSync(
      archivePath,
      storedZip({ 'A380/a380.acf': 'acf', 'A380/liveries/Qantas/objects/a.png': 'png' })
    );
    const result = await extractZip({ archivePath, targetDir });
    expect(result.ok).toBe(true);
    expect(fs.readFileSync(path.join(targetDir, 'A380/a380.acf'), 'utf8')).toBe('acf');
    expect(
      fs.readFileSync(path.join(targetDir, 'A380/liveries/Qantas/objects/a.png'), 'utf8')
    ).toBe('png');
  });

  // X-DISPATCH-BK: a folder the system refused threw inside the archive reader's event and
  // reached main as an uncaught exception. It must come back as a failed install instead.
  it('fails the install, and throws nothing, when a folder cannot be made', async () => {
    // A file stands where the archive needs a folder: mkdir is refused on every system.
    fs.writeFileSync(path.join(targetDir, 'A380'), 'in the way');
    fs.writeFileSync(archivePath, storedZip({ 'A380/a380.acf': 'acf' }));
    const result = await extractZip({ archivePath, targetDir });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('EXTRACTION_FAILED');
  });
});
