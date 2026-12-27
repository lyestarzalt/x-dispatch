import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSceneryDetails } from './details';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-details-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('readSceneryDetails', () => {
  it('sums sizes and lists the top folders, largest first', async () => {
    fs.mkdirSync(path.join(dir, 'Earth nav data', '+40+000'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'objects'));
    fs.writeFileSync(
      path.join(dir, 'Earth nav data', '+40+000', '+47+008.dsf'),
      Buffer.alloc(3000)
    );
    fs.writeFileSync(path.join(dir, 'objects', 'a.obj'), Buffer.alloc(1000));
    fs.writeFileSync(path.join(dir, 'library.txt'), Buffer.alloc(10));

    const details = await readSceneryDetails(dir);
    expect(details.sizeBytes).toBe(4010);
    expect(details.fileCount).toBe(3);
    expect(details.truncated).toBe(false);
    expect(details.tree.map((node) => [node.name, node.dir, node.sizeBytes])).toEqual([
      ['Earth nav data', true, 3000],
      ['objects', true, 1000],
      ['library.txt', false, 10],
    ]);
    expect(details.tree[0]?.children?.[0]).toMatchObject({ name: '+40+000', sizeBytes: 3000 });
  });
});
