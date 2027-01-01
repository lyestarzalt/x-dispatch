import { describe, expect, it } from 'vitest';
import { unzip } from './unzipFixture';
import { zipArchive } from './zip';

describe('zipArchive', () => {
  it('writes files a zip reader gets back unchanged', async () => {
    const long = 'Cleared to land runway 27L. '.repeat(400);
    const archive = zipArchive([
      { name: 'manifest.json', data: Buffer.from('{"name":"x-dispatch"}') },
      { name: 'server/index.js', data: Buffer.from(long) },
      { name: 'notes/Zürich.txt', data: Buffer.from('LSZH') },
      { name: 'empty.txt', data: Buffer.alloc(0) },
    ]);
    expect(await unzip(archive)).toEqual({
      'manifest.json': '{"name":"x-dispatch"}',
      'server/index.js': long,
      'notes/Zürich.txt': 'LSZH',
      'empty.txt': '',
    });
    // The long file is stored compressed.
    expect(archive.length).toBeLessThan(long.length / 4);
  });

  it('gives the same bytes for the same files', () => {
    const files = [{ name: 'a.txt', data: Buffer.from('a') }];
    expect(zipArchive(files).equals(zipArchive(files))).toBe(true);
  });
});
