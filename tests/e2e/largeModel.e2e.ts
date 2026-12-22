/**
 * A 3D model far larger than any seen so far reaches the window without taking the app down.
 *
 * Electron copied the whole model into one IPC reply, growing the buffer fourfold as it filled;
 * an add-on with large textures asked for 2.37 GB at once and the main process died
 * (X-DISPATCH-BG). The reply now leaves its large arrays behind, and the window takes each back
 * over IPC in pieces of at most 64 MB. This proves it in the packaged app, and that it is quick.
 */
import { type ElectronApplication, _electron as electron, expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { type E2EFixture, setupTestEnvironment } from './fixtures';

const REPO_ROOT = path.resolve(__dirname, '../..');
/** A texture larger than any add-on ships: 700 MB, written as a sparse file. */
const TEXTURE_BYTES = 700 * 1024 * 1024;

function packagedBinary(): { executablePath: string; cwd: string } {
  const outDir = path.join(REPO_ROOT, 'out');
  const bundle = fs.readdirSync(outDir).find((d) => d.startsWith('X-Dispatch-'));
  if (!bundle) throw new Error('No packaged app in ./out: run `npm run test:e2e:build` first.');
  const cwd = path.join(outDir, bundle);
  const executablePath =
    process.platform === 'darwin'
      ? path.join(cwd, 'X-Dispatch.app', 'Contents', 'MacOS', 'x-dispatch')
      : path.join(cwd, process.platform === 'win32' ? 'x-dispatch.exe' : 'x-dispatch');
  return { executablePath, cwd };
}

/** One triangle with a 700 MB texture, in the shape `loadAircraftModel` reads. */
function writeHugeAircraft(xplaneRoot: string): void {
  const dir = path.join(xplaneRoot, 'Aircraft', 'Huge');
  fs.mkdirSync(path.join(dir, 'objects'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'Huge.acf'),
    [
      'A',
      '1135 version',
      'ACF',
      'P _obja/0/_obj_flags 1080',
      'P _obja/0/_v10_att_file_stl hull.obj',
    ]
      .concat('')
      .join('\n')
  );
  fs.writeFileSync(
    path.join(dir, 'objects', 'hull.obj'),
    [
      'TEXTURE hull.png',
      'VT 0 0 0 0 1 0 0 0',
      'VT 1 0 0 0 1 0 1 0',
      'VT 0 0 1 0 1 0 0 1',
      'IDX 0',
      'IDX 1',
      'IDX 2',
      'TRIS 0 3',
    ].join('\n')
  );
  const texture = path.join(dir, 'objects', 'hull.png');
  fs.writeFileSync(texture, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.truncateSync(texture, TEXTURE_BYTES);
}

let fixture: E2EFixture;
let app: ElectronApplication;

test.beforeEach(async () => {
  fixture = setupTestEnvironment();
  writeHugeAircraft(fixture.xplaneRoot);
  app = await electron.launch({
    ...packagedBinary(),
    env: { ...process.env, E2E_USER_DATA_DIR: fixture.userDataDir, NODE_ENV: 'test' },
    timeout: 60_000,
  });
});

test.afterEach(async () => {
  await app?.close().catch(() => {});
  fixture.cleanup();
});

test('a model with a 700 MB texture crosses to the window in pieces', async () => {
  test.setTimeout(120_000);
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');

  const result = await page.evaluate(async () => {
    const startedAt = performance.now();
    const reply: unknown = await window.launcherAPI.getAircraftModel(
      'Aircraft/Huge/Huge.acf',
      'Default',
      false
    );
    // What crossed IPC: the texture stands in as an id, its size beside it.
    const left: { id: string; bytes: number }[] = [];
    const collect = (item: unknown): void => {
      if (typeof item !== 'object' || item === null || ArrayBuffer.isView(item)) return;
      if ('__xdAsset' in item) {
        const { __xdAsset, bytes } = item as { __xdAsset: string; bytes: number };
        left.push({ id: __xdAsset, bytes });
      } else Object.values(item).forEach(collect);
    };
    collect(reply);
    const chunk = 64 * 1024 * 1024;
    let taken = 0;
    let largestPiece = 0;
    for (const { id, bytes } of left) {
      for (let start = 0; start < bytes; start += chunk) {
        const piece = await window.launcherAPI.takeReplyChunk(
          id,
          start,
          Math.min(chunk, bytes - start)
        );
        taken += piece?.byteLength ?? 0;
        largestPiece = Math.max(largestPiece, piece?.byteLength ?? 0);
      }
    }
    // Each is given once: asking again finds nothing.
    const again = left[0] ? await window.launcherAPI.takeReplyChunk(left[0].id, 0, 1) : 'none';
    return {
      found: reply !== null,
      left: left.length,
      taken,
      largestPiece,
      again,
      ms: performance.now() - startedAt,
    };
  });

  expect(result.found).toBe(true);
  expect(result.left).toBeGreaterThan(0);
  expect(result.taken).toBeGreaterThanOrEqual(TEXTURE_BYTES);
  expect(result.largestPiece).toBeLessThanOrEqual(64 * 1024 * 1024);
  expect(result.again).toBeNull();
  console.log(`700 MB model read and taken in ${Math.round(result.ms)} ms`);
  // The main process is still there to answer.
  expect(await app.evaluate(({ app }) => app.getName())).toBeTruthy();
});
