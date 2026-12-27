import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unknownReason } from './classifier';
import { scanSceneryFolder } from './folderScanner';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-unknown-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('why a pack is unknown', () => {
  it('names the subfolder that is the real pack', async () => {
    fs.mkdirSync(path.join(dir, 'EGLL v2', 'Earth nav data'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'EGLL v2', 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');
    const scan = await scanSceneryFolder(dir);
    expect(scan.nestedPack).toBe('EGLL v2');
    expect(unknownReason(scan)).toBe('NESTED_FOLDER');
  });

  it('tells an empty folder from one with files X-Plane cannot use', async () => {
    fs.writeFileSync(path.join(dir, '.DS_Store'), '');
    expect(unknownReason(await scanSceneryFolder(dir))).toBe('EMPTY_FOLDER');
    fs.writeFileSync(path.join(dir, 'readme.pdf'), 'x');
    expect(unknownReason(await scanSceneryFolder(dir))).toBe('NO_SCENERY_FILES');
  });

  it('sees a sam.xml at the root', async () => {
    fs.writeFileSync(path.join(dir, 'sam.xml'), '<scenery/>');
    expect((await scanSceneryFolder(dir)).hasSamXml).toBe(true);
  });
});
