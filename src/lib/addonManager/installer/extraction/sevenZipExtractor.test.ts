import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { type ArchiveSourceRef, listArchiveEntries } from '../detection/ArchiveScanner';
import {
  SEVEN_ZIP_NO_PASSWORD,
  collectSevenZipStderr,
  extractSevenZip,
  get7zipPath,
  moveContentsUp,
  sevenZipBaseOptions,
  sevenZipErrorCode,
  unpackedBinaryPath,
} from './sevenZipExtractor';

describe('collectSevenZipStderr', () => {
  it('keeps every chunk, so a password failure survives a split stderr', () => {
    // `7z l` writes a blank line first; when the OS delivers it as its own chunk,
    // node-7z keeps that chunk and drops the one with the error (first chunk wins).
    const stderr = new EventEmitter();
    const stream = { _childProcess: { stderr } };
    const text = collectSevenZipStderr(stream);
    stderr.emit('data', Buffer.from('\n'));
    stderr.emit(
      'data',
      Buffer.from('ERROR: Hidden.7z : Can not open encrypted archive. Wrong password?\n')
    );
    expect(text()).toContain('Wrong password?');
    expect(
      sevenZipErrorCode({ message: 'unknown error', stderr: text() }, '/a.7z', undefined)
    ).toEqual({
      code: 'PASSWORD_REQUIRED',
      path: '/a.7z',
    });
  });

  it('reads nothing from a stream without a child process', () => {
    expect(collectSevenZipStderr({})()).toBe('');
  });
});

describe('sevenZipErrorCode', () => {
  it('reads the password failure from stderr when node-7z gives no message', () => {
    const failure = {
      message: 'unknown error',
      stderr: 'ERROR: Wrong password? : Plane/plane.acf',
    };
    expect(sevenZipErrorCode(failure, '/a.7z', undefined)).toEqual({
      code: 'PASSWORD_REQUIRED',
      path: '/a.7z',
    });
    expect(sevenZipErrorCode(failure, '/a.7z', 'nope')).toEqual({
      code: 'INVALID_PASSWORD',
      path: '/a.7z',
    });
  });

  it('spots a header-encrypted archive', () => {
    const failure = { message: 'Can not open encrypted archive. Wrong password?' };
    expect(sevenZipErrorCode(failure, '/a.7z', undefined).code).toBe('PASSWORD_REQUIRED');
  });

  it('keeps anything else as an extraction failure with the text', () => {
    expect(
      sevenZipErrorCode(
        { message: 'unknown error', stderr: 'ERROR: Data Error' },
        '/a.7z',
        undefined
      )
    ).toEqual({
      code: 'EXTRACTION_FAILED',
      path: '/a.7z',
      reason: 'unknown error ERROR: Data Error',
    });
    expect(sevenZipErrorCode({}, '/a.7z', undefined)).toMatchObject({ reason: 'unknown error' });
  });
});

describe('unpackedBinaryPath', () => {
  it('points a packaged binary at the unpacked copy', () => {
    expect(
      unpackedBinaryPath(
        'C:\\Users\\me\\AppData\\Local\\XDispatch\\current\\resources\\app.asar\\node_modules\\7zip-bin\\win\\x64\\7za.exe'
      )
    ).toBe(
      'C:\\Users\\me\\AppData\\Local\\XDispatch\\current\\resources\\app.asar.unpacked\\node_modules\\7zip-bin\\win\\x64\\7za.exe'
    );
    expect(
      unpackedBinaryPath('/opt/X-Dispatch/resources/app.asar/node_modules/7zip-bin/linux/x64/7za')
    ).toBe('/opt/X-Dispatch/resources/app.asar.unpacked/node_modules/7zip-bin/linux/x64/7za');
  });

  it('leaves a development path alone', () => {
    expect(unpackedBinaryPath('/repo/node_modules/7zip-bin/mac/arm64/7za')).toBe(
      '/repo/node_modules/7zip-bin/mac/arm64/7za'
    );
  });
});

describe('moveContentsUp', () => {
  it('moves a folder up when macOS takes each `._` sidecar along with its file', async () => {
    // simHeaven_X-World_Vegetation_Library.7z on an exFAT drive (Sentry X-DISPATCH-8D):
    // renaming `name` also moves `._name`, so the sidecar listed a moment ago is gone.
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-7z-'));
    const source = path.join(target, 'Pack');
    fs.mkdirSync(source);
    for (const name of ['### README ###.txt', '._### README ###.txt', 'library.txt']) {
      fs.writeFileSync(path.join(source, name), name);
    }
    const real = fs.promises.rename.bind(fs.promises);
    const rename = vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      await real(from, to);
      const sidecar = path.join(path.dirname(String(from)), `._${path.basename(String(from))}`);
      if (fs.existsSync(sidecar)) {
        await real(sidecar, path.join(path.dirname(String(to)), path.basename(sidecar)));
      }
    });
    try {
      await moveContentsUp(source, target);
      expect(fs.readdirSync(target).sort()).toEqual([
        '### README ###.txt',
        '._### README ###.txt',
        'library.txt',
      ]);
    } finally {
      rename.mockRestore();
      fs.rmSync(target, { recursive: true, force: true });
    }
  });
});

describe('file names outside ASCII', () => {
  it('asks 7-Zip for UTF-8 names on every call', () => {
    // Windows 7-Zip prints names in the console code page otherwise (X-DISPATCH-9G).
    expect(sevenZipBaseOptions('/bin/7za', undefined)).toEqual({
      $bin: '/bin/7za',
      password: SEVEN_ZIP_NO_PASSWORD,
      charset: 'UTF-8',
    });
    expect(sevenZipBaseOptions('/bin/7za', 'secret').password).toBe('secret');
  });

  it('lists and extracts a livery under a folder named in Chinese', async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-7z-utf8-'));
    try {
      const livery = path.join(work, 'src', 'B737-800涂装', 'Xiamen Airlines Retro', 'objects');
      fs.mkdirSync(livery, { recursive: true });
      fs.writeFileSync(path.join(livery, 'fuselage.png'), 'paint');
      const archive = path.join(work, 'B737-800涂装.7z');
      execFileSync(await get7zipPath(), ['a', archive, 'B737-800涂装'], {
        cwd: path.join(work, 'src'),
      });

      const listed = await listArchiveEntries({
        format: '7z',
        readPath: archive,
      } as ArchiveSourceRef);
      expect(listed.ok && listed.value.map((entry) => entry.path)).toContain(
        'B737-800涂装/Xiamen Airlines Retro/objects/fuselage.png'
      );

      const target = path.join(work, 'out');
      const result = await extractSevenZip({
        archivePath: archive,
        targetDir: target,
        internalRoot: 'B737-800涂装/Xiamen Airlines Retro/',
      });
      expect(result.ok).toBe(true);
      expect(fs.readFileSync(path.join(target, 'objects', 'fuselage.png'), 'utf8')).toBe('paint');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
});
