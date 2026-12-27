import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return {
    default: {
      info: noop,
      warn: noop,
      error: noop,
      debug: noop,
      main: channel,
      data: channel,
      ipc: channel,
      security: channel,
      launcher: channel,
      tracker: channel,
      addon: channel,
    },
    getLogPath: () => '/tmp/test.log',
  };
});

const { ProfileManager } = await import('./ProfileManager');

let root: string;
let xp: string;
let appData: string;
let simRunning: boolean;

const iniPath = () => path.join(xp, 'Custom Scenery', 'scenery_packs.ini');
const disabledInIni = () =>
  fs
    .readFileSync(iniPath(), 'utf-8')
    .split('\n')
    .filter((line) => line.startsWith('SCENERY_PACK_DISABLED'))
    .map((line) => line.replace('SCENERY_PACK_DISABLED Custom Scenery/', '').replace(/\/$/, ''));
const manager = () =>
  new ProfileManager(xp, appData, {
    isSimRunning: async () => simRunning,
    now: () => 1_700_000_000_000,
  });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-profiles-'));
  xp = path.join(root, 'X-Plane 12');
  appData = path.join(root, 'appData');
  simRunning = false;
  fs.mkdirSync(appData);
  for (const pack of ['Alps', 'EGLL', 'KJFK']) {
    fs.mkdirSync(path.join(xp, 'Custom Scenery', pack, 'Earth nav data'), { recursive: true });
  }
  fs.mkdirSync(path.join(xp, 'Resources', 'plugins'), { recursive: true });
  fs.mkdirSync(path.join(xp, 'Aircraft'), { recursive: true });
  fs.writeFileSync(
    iniPath(),
    [
      'I',
      '1000 Version',
      'SCENERY',
      '',
      'SCENERY_PACK Custom Scenery/EGLL/',
      'SCENERY_PACK_DISABLED Custom Scenery/KJFK/',
      'SCENERY_PACK Custom Scenery/Alps/',
      '',
    ].join('\n')
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('ProfileManager', () => {
  it('saves the scenery in force, applies it later and keeps the file in X-Plane shape', async () => {
    const created = await manager().create({
      name: '  Europe  ',
      modules: ['scenery'],
      preferenceSetId: null,
    });
    expect(created.ok && created.value).toMatchObject({
      name: 'Europe',
      scenery: ['KJFK'],
      plugins: null,
    });
    if (!created.ok) return;

    // The pilot changes things by hand, then goes back to the profile.
    const changed = await manager().apply(
      { scenery: ['EGLL', 'Alps'], plugins: null, scripts: null, aircraft: null },
      { remember: false }
    );
    expect(changed.ok && changed.value.changed.scenery).toBe(3);
    expect(disabledInIni()).toEqual(['EGLL', 'Alps']);

    const applied = await manager().apply(created.value.id, { remember: true });
    expect(applied.ok && applied.value.changed.scenery).toBe(3);
    expect(disabledInIni()).toEqual(['KJFK']);
    expect(fs.readFileSync(iniPath(), 'utf-8').startsWith('I\n1000 Version\nSCENERY\n\n')).toBe(
      true
    );
  });

  it('puts back the setup from before, once, however many setups were applied on top', async () => {
    const one = { scenery: ['EGLL'], plugins: null, scripts: null, aircraft: null };
    const two = { scenery: ['Alps'], plugins: null, scripts: null, aircraft: null };
    await manager().apply(one, { remember: true });
    await manager().apply(two, { remember: true });
    expect(manager().state().hasPrevious).toBe(true);
    expect(disabledInIni()).toEqual(['Alps']);

    const restored = await manager().restorePrevious();
    expect(restored.ok).toBe(true);
    expect(disabledInIni()).toEqual(['KJFK']);
    expect(manager().state().hasPrevious).toBe(false);
    expect((await manager().restorePrevious()).ok).toBe(false);
  });

  it('refuses an unknown profile and an empty name', async () => {
    expect(await manager().apply('nope', { remember: false })).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    const unnamed = await manager().create({
      name: '  ',
      modules: ['scenery'],
      preferenceSetId: null,
    });
    expect(unnamed.ok).toBe(false);
  });

  it('stores a preferences set, refuses to apply it while X-Plane runs, then copies it in', async () => {
    const prefs = path.join(xp, 'Output', 'preferences');
    fs.mkdirSync(prefs, { recursive: true });
    fs.writeFileSync(path.join(prefs, 'X-Plane.prf'), 'vr=1');
    const saved = await manager().savePreferences('VR');
    expect(saved.ok && saved.value).toMatchObject({ name: 'VR', fileCount: 1 });
    if (!saved.ok) return;

    fs.writeFileSync(path.join(prefs, 'X-Plane.prf'), 'vr=0');
    simRunning = true;
    expect(await manager().applyPreferences(saved.value.id)).toEqual({
      ok: false,
      error: { code: 'SIM_RUNNING' },
    });
    simRunning = false;
    expect((await manager().applyPreferences(saved.value.id)).ok).toBe(true);
    expect(fs.readFileSync(path.join(prefs, 'X-Plane.prf'), 'utf-8')).toBe('vr=1');
    // The preferences it replaced are kept.
    const backups = fs.readdirSync(path.join(xp, 'Output', 'preferences_backups'));
    expect(backups).toHaveLength(1);
    expect(
      fs.readFileSync(
        path.join(xp, 'Output', 'preferences_backups', backups[0]!, 'X-Plane.prf'),
        'utf-8'
      )
    ).toBe('vr=0');
  });

  it('keeps profiles of two X-Plane folders apart', async () => {
    await manager().create({ name: 'A', modules: ['scenery'], preferenceSetId: null });
    const other = new ProfileManager(path.join(root, 'Other'), appData);
    expect(other.state().profiles).toEqual([]);
    expect(manager().state().profiles).toHaveLength(1);
  });
});
