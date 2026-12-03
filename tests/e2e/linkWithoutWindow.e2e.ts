/**
 * A link that arrives while the app runs with no main window must bring one up
 * and apply the link there. It used to be queued in silence: the log said
 * "App URL: route" and nothing appeared until the Dock icon was clicked.
 *
 * macOS only: elsewhere the app quits with its last window.
 */
import {
  type ElectronApplication,
  type Page,
  _electron as electron,
  expect,
  test,
} from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { type E2EFixture, setupTestEnvironment } from './fixtures';

const REPO_ROOT = path.resolve(__dirname, '../..');

function resolveAppEntry(): { executablePath: string; cwd: string } {
  const outDir = path.join(REPO_ROOT, 'out');
  const bundle = fs.readdirSync(outDir).find((d) => d.startsWith('X-Dispatch-'));
  if (!bundle) throw new Error('No packaged app under out/; run `npm run package` first.');
  const bundleDir = path.join(outDir, bundle);
  return {
    executablePath: path.join(bundleDir, 'X-Dispatch.app', 'Contents', 'MacOS', 'x-dispatch'),
    cwd: bundleDir,
  };
}

test.skip(process.platform !== 'darwin', 'Only macOS keeps the app running with no window');

let fixture: E2EFixture;
let app: ElectronApplication;

test.beforeEach(async () => {
  fixture = setupTestEnvironment();
  const { executablePath, cwd } = resolveAppEntry();
  app = await electron.launch({
    executablePath,
    cwd,
    env: {
      ...(process.env as Record<string, string>),
      E2E_USER_DATA_DIR: fixture.userDataDir,
      NODE_ENV: 'test',
    },
    timeout: 60_000,
  });
});

test.afterEach(async () => {
  await app?.close().catch(() => {});
  fixture.cleanup();
});

test('a link opens a window when the app has none', async () => {
  const first = await app.firstWindow();
  await expect(first.getByPlaceholder(/search airports/i)).toBeVisible({ timeout: 30_000 });

  // The window goes away for good while the app stays in the Dock.
  const closed = first.waitForEvent('close');
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) win.destroy();
  });
  await closed;

  // What macOS sends when a link is clicked.
  const opened = app.waitForEvent('window', { timeout: 15_000 });
  await app.evaluate(({ app: a }) => {
    a.emit('open-url', { preventDefault: () => undefined }, 'xdispatch://airport/KJFK');
  });
  const second: Page = await opened;

  await expect(second.getByText(/John F Kennedy/i).first()).toBeVisible({ timeout: 30_000 });
});
