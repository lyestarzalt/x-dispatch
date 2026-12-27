import { execFileSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMinimalLnk } from '@/lib/utils/buildLnkFixture';
import { buildDsf } from '../core/dsfFixture';
import { InstallerManager } from './InstallerManager';
import type { InstallTask } from './types';

vi.mock('@/lib/utils/logger', () => {
  const scope = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: { addon: scope, security: scope } };
});

let dir: string;
let xplane: string;

/** The 7-Zip we ship makes every fixture: zip, 7z, encrypted, split. */
async function sevenZip(): Promise<string> {
  const { path7za } = await import('7zip-bin');
  return path7za;
}

/** Write `files` (archive path → content) under `root` and return the folder. */
function tree(root: string, files: Record<string, string>): string {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

async function archive(
  name: string,
  files: Record<string, string>,
  extra: string[] = []
): Promise<string> {
  const src = tree(fs.mkdtempSync(path.join(dir, 'src-')), files);
  const out = path.join(dir, name);
  execFileSync(await sevenZip(), ['a', '-y', ...extra, out, '.'], { cwd: src, stdio: 'ignore' });
  return out;
}

function readTree(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string, rel: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, childRel);
      else result[childRel] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(root, '');
  return result;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-installer-'));
  xplane = path.join(dir, 'X-Plane 12');
  fs.mkdirSync(xplane);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

async function installFirst(manager: InstallerManager, filePath: string, passwords = {}) {
  const analyzed = await manager.analyze([filePath], passwords);
  expect(analyzed.ok).toBe(true);
  if (!analyzed.ok) throw new Error(analyzed.error.code);
  const item = analyzed.value[0];
  expect(item).toBeDefined();
  if (!item) throw new Error('nothing detected');
  const [task] = manager.prepareInstallTasks([item]);
  if (!task) throw new Error('no task');
  const installed = await manager.install([task]);
  expect(installed.ok).toBe(true);
  if (!installed.ok) throw new Error(installed.error.code);
  return { item, task, result: installed.value[0] };
}

describe('InstallerManager.analyze', () => {
  it('reports a file that is not an archive as not an archive', async () => {
    const file = path.join(dir, 'setup.exe');
    fs.writeFileSync(file, 'MZ');
    const result = await new InstallerManager(xplane).analyze([file]);
    expect(result).toEqual({
      ok: false,
      error: { code: 'NOT_ARCHIVE', path: file, folder: false },
    });
  });

  it('keeps the error code for an archive that cannot be read', async () => {
    const file = path.join(dir, 'broken.zip');
    fs.writeFileSync(file, 'not a zip');
    const result = await new InstallerManager(xplane).analyze([file]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(typeof result.error.code).toBe('string');
  });

  it('installs an aircraft from a zip', async () => {
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'acf',
      'Bird/objects/wing.obj': 'obj',
      'Bird/skunkcrafts_updater.cfg': 'module|Bird\nversion|2.4.1\n',
      '__MACOSX/Bird/._bird.acf': 'junk',
    });
    const { item, result } = await installFirst(new InstallerManager(xplane), zip);
    expect(item.addonType).toBe('Aircraft');
    expect(item.versionInfo).toEqual({ version: '2.4.1', source: 'skunkcrafts_updater.cfg' });
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
      'bird.acf': 'acf',
      'objects/wing.obj': 'obj',
      'skunkcrafts_updater.cfg': 'module|Bird\nversion|2.4.1\n',
    });
  });

  it('installs a plugin from a 7z, stripping the add-on folder', async () => {
    const seven = await archive('Plug.7z', {
      'MyPlugin/64/win.xpl': 'xpl',
      'MyPlugin/readme.txt': 'hi',
    });
    const { item } = await installFirst(new InstallerManager(xplane), seven);
    expect(item.addonType).toBe('Plugin');
    expect(readTree(path.join(xplane, 'Resources', 'plugins', 'MyPlugin'))).toEqual({
      '64/win.xpl': 'xpl',
      'readme.txt': 'hi',
    });
  });

  it('installs a scenery library from the folder that holds library.txt, not the wrapper above it', async () => {
    // Airport_Environment_HD_2.13.zip (Sentry X-DISPATCH-9G): the library sits one folder down.
    const zip = await archive('Airport_Environment_HD_2.13.zip', {
      'Part 1 (Read me)/readme.txt': 'read me',
      'Part 2 (Scenery library)/Airport_Environment_HD/library.txt': 'A\n800\nLIBRARY',
      'Part 2 (Scenery library)/Airport_Environment_HD/objects/lamp.obj': 'obj',
    });
    const { item, result } = await installFirst(new InstallerManager(xplane), zip);
    expect(item.addonType).toBe('SceneryLibrary');
    expect(result?.errorCode).toBeUndefined();
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Custom Scenery', 'Airport_Environment_HD'))).toEqual({
      'library.txt': 'A\n800\nLIBRARY',
      'objects/lamp.obj': 'obj',
    });
  });

  it('installs a zip of bare scenery tiles as a pack, inside Earth nav data', async () => {
    // XP11_HD_Mesh_V4_-30+110-Australia.zip (Sentry X-DISPATCH-9G): tile folders and nothing else.
    const zip = await archive('XP11_HD_Mesh_V4_-30+110-Australia.zip', {
      '-30+110/-27+115.dsf': 'dsf a',
      '-30+110/-28+114.dsf': 'dsf b',
    });
    const { item, result } = await installFirst(new InstallerManager(xplane), zip);
    expect(item.addonType).toBe('Scenery');
    expect(result?.errorCode).toBeUndefined();
    expect(result?.success).toBe(true);
    expect(
      readTree(path.join(xplane, 'Custom Scenery', 'XP11_HD_Mesh_V4_-30+110-Australia'))
    ).toEqual({
      'Earth nav data/-30+110/-27+115.dsf': 'dsf a',
      'Earth nav data/-30+110/-28+114.dsf': 'dsf b',
    });
  });

  it('refuses an install the drive has no room for, before extracting', async () => {
    const zip = await archive('Bird.zip', { 'Bird/bird.acf': 'acf' });
    const statfs = vi
      .spyOn(fs.promises, 'statfs')
      .mockResolvedValue({ bavail: 0, bsize: 4096 } as fs.StatsFs);
    try {
      const { result } = await installFirst(new InstallerManager(xplane), zip);
      expect(result?.success).toBe(false);
      expect(result?.errorCode).toBe('DISK_SPACE');
      expect(fs.existsSync(path.join(xplane, 'Aircraft', 'Bird'))).toBe(false);
      expect(fs.readdirSync(xplane).filter((n) => n.startsWith('.xdispatch-staging'))).toEqual([]);
    } finally {
      statfs.mockRestore();
    }
  });

  it('installs from a dropped folder', async () => {
    const folder = tree(path.join(dir, 'KSEA Seattle'), {
      'Earth nav data/+40-130/+47-123.dsf': 'dsf',
      'Earth nav data/apt.dat': 'apt',
      'library.txt': 'lib',
    });
    const { item } = await installFirst(new InstallerManager(xplane), folder);
    expect(item.addonType).toBe('Scenery');
    expect(item.archiveFormat).toBe('folder');
    expect(readTree(path.join(xplane, 'Custom Scenery', 'KSEA Seattle'))).toEqual({
      'Earth nav data/+40-130/+47-123.dsf': 'dsf',
      'Earth nav data/apt.dat': 'apt',
      'library.txt': 'lib',
    });
  });

  it('finds the add-on inside a nested archive and installs it', async () => {
    const inner = await archive('A330.7z', { 'A330/a330.acf': 'acf' });
    const outer = await archive('Download.zip', {
      'readme.txt': 'extract the 7z',
      'A330.7z': fs.readFileSync(inner, 'latin1'),
    });
    // the zip must hold the real 7z bytes, not a latin1 round trip
    const manager = new InstallerManager(xplane);
    const src = fs.mkdtempSync(path.join(dir, 'nested-'));
    fs.copyFileSync(inner, path.join(src, 'A330.7z'));
    fs.writeFileSync(path.join(src, 'readme.txt'), 'extract the 7z');
    execFileSync(await sevenZip(), ['a', '-y', outer, '.'], { cwd: src, stdio: 'ignore' });

    const { item } = await installFirst(manager, outer);
    expect(item.addonType).toBe('Aircraft');
    expect(item.extractionChain).toEqual([{ entryPath: 'A330.7z' }]);
    expect(item.warnings).toEqual([{ code: 'NESTED_ARCHIVE', params: { name: 'A330.7z' } }]);
    expect(readTree(path.join(xplane, 'Aircraft', 'A330'))).toEqual({ 'a330.acf': 'acf' });
  });

  it('asks for a password, rejects a wrong one, and installs with the right one', async () => {
    const zip = await archive('Secret.zip', { 'Plane/plane.acf': 'acf' }, ['-phunter2']);
    const manager = new InstallerManager(xplane);

    const noPassword = await manager.analyze([zip]);
    expect(noPassword).toEqual({ ok: false, error: { code: 'PASSWORD_REQUIRED', path: zip } });

    const wrong = await manager.analyze([zip], { [zip]: 'nope' });
    expect(wrong).toEqual({ ok: false, error: { code: 'INVALID_PASSWORD', path: zip } });

    const { item } = await installFirst(manager, zip, { [zip]: 'hunter2' });
    expect(item.password).toBe('hunter2');
    expect(readTree(path.join(xplane, 'Aircraft', 'Plane'))).toEqual({ 'plane.acf': 'acf' });
  });

  it('asks for a password when a 7z hides its file names', async () => {
    const seven = await archive('Hidden.7z', { 'Plane/plane.acf': 'acf' }, [
      '-phunter2',
      '-mhe=on',
    ]);
    const manager = new InstallerManager(xplane);
    const noPassword = await manager.analyze([seven]);
    expect(noPassword).toEqual({ ok: false, error: { code: 'PASSWORD_REQUIRED', path: seven } });
    const { item } = await installFirst(manager, seven, { [seven]: 'hunter2' });
    expect(item.addonType).toBe('Aircraft');
  });

  it('opens a split 7z from any of its volumes and names a missing one', async () => {
    const big = 'x'.repeat(40_000);
    const first = await archive('Big.7z', { 'Big/big.acf': big }, ['-v10k', '-mx0']);
    expect(fs.existsSync(`${first}.002`)).toBe(true);
    const manager = new InstallerManager(xplane);

    const fromSecond = await manager.analyze([`${first}.002`]);
    expect(fromSecond.ok).toBe(true);
    if (fromSecond.ok) expect(fromSecond.value[0]?.addonType).toBe('Aircraft');

    const { item } = await installFirst(manager, `${first}.001`);
    expect(item.displayName).toBe('Big');
    expect(readTree(path.join(xplane, 'Aircraft', 'Big'))['big.acf']).toBe(big);

    fs.rmSync(`${first}.002`);
    const missing = await manager.analyze([`${first}.001`]);
    expect(missing).toEqual({
      ok: false,
      error: { code: 'MISSING_VOLUME', path: `${first}.001`, missing: 'Big.7z.002' },
    });
  });

  it('recognises a livery and installs it into the matching aircraft', async () => {
    tree(path.join(xplane, 'Aircraft', 'Laminar', 'Cessna 172'), { 'Cessna_172SP.acf': 'acf' });
    const zip = await archive('N12345.zip', {
      'N12345/Cessna_172SP_icon11.png': 'png',
      'N12345/objects/fuselage.png': 'tex',
    });
    const { item, task } = await installFirst(new InstallerManager(xplane), zip);
    expect(item.addonType).toBe('Livery');
    expect(item.liveryInfo).toEqual({
      aircraftTypeId: 'acf:Cessna_172SP',
      aircraftName: 'Cessna_172SP',
    });
    expect(task.warnings).toEqual([]);
    expect(
      readTree(path.join(xplane, 'Aircraft', 'Laminar', 'Cessna 172', 'liveries', 'N12345'))
    ).toEqual({ 'Cessna_172SP_icon11.png': 'png', 'objects/fuselage.png': 'tex' });
  });

  it('warns when the livery’s aircraft is not installed', async () => {
    const zip = await archive('KLM.zip', { 'KLM/objects/fuselage320_1.dds': 'tex' });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const [task] = manager.prepareInstallTasks([analyzed.value[0]]);
    expect(task?.warnings).toEqual([
      { code: 'AIRCRAFT_NOT_FOUND', params: { aircraft: 'ToLiss A320' } },
    ]);
  });

  it('reads cycle.json and routes navdata by provider', async () => {
    const zip = await archive('Navdata.zip', {
      'GNS430/navdata/cycle.json': JSON.stringify({
        name: 'X-Plane GNS430',
        cycle: 2411,
        revision: 1,
      }),
      'GNS430/navdata/ATS.txt': 'ats',
    });
    const manager = new InstallerManager(xplane);
    const { item, task } = await installFirst(manager, zip);
    expect(item.addonType).toBe('Navdata');
    expect(item.navdataInfo).toEqual({ name: 'X-Plane GNS430', cycle: '2411', revision: '1' });
    expect(task.targetPath).toBe(path.join(xplane, 'Custom Data', 'GNS430'));
    expect(readTree(task.targetPath)).toEqual({
      'navdata/cycle.json': JSON.stringify({ name: 'X-Plane GNS430', cycle: 2411, revision: 1 }),
      'navdata/ATS.txt': 'ats',
    });
  });

  it('opens an archive whose extension lies about its format', async () => {
    const seven = await archive('Real7z.zip', { 'Plug/plug.xpl': 'xpl' }, ['-t7z']);
    const { item } = await installFirst(new InstallerManager(xplane), seven);
    expect(item.addonType).toBe('Plugin');
    expect(item.archiveFormat).toBe('7z');
  });

  it('shows what an install replaces: the installed version and navdata cycle', async () => {
    tree(path.join(xplane, 'Aircraft', 'Bird'), { 'bird.acf': 'old', 'version.txt': '1.0.0\n' });
    tree(path.join(xplane, 'Custom Data'), {
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2410' }),
    });
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'new',
      'Bird/version.txt': '2.0.0\n',
    });
    const nav = await archive('Nav.zip', {
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2411' }),
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip, nav]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    const [bird, navdata] = manager.prepareInstallTasks(analyzed.value);
    expect(bird).toMatchObject({
      conflictExists: true,
      existingVersion: '1.0.0',
      installMode: 'overwrite',
    });
    expect(bird?.versionInfo?.version).toBe('2.0.0');
    expect(navdata).toMatchObject({
      conflictExists: true,
      existingNavdata: { name: 'X-Plane 12', cycle: '2410' },
    });
  });

  it('clean-installs an aircraft and puts its liveries and settings back', async () => {
    tree(path.join(xplane, 'Aircraft', 'Bird'), {
      'bird.acf': 'old',
      'stale.obj': 'gone',
      'Bird_prefs.txt': 'my settings',
      'liveries/Old/wing.png': 'png',
      'liveries/Shipped/wing.png': 'old shipped',
    });
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'new',
      'Bird/liveries/Shipped/wing.png': 'new shipped',
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const [task] = manager.prepareInstallTasks([analyzed.value[0]]);
    if (!task) throw new Error('no task');
    task.installMode = 'clean';
    const installed = await manager.install([task]);
    if (!installed.ok) throw new Error(installed.error.code);
    const result = installed.value[0];
    expect(result?.success).toBe(true);
    expect(result?.backupPath).toMatch(/Bird\.backup_\d+$/);
    expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
      'bird.acf': 'new',
      'Bird_prefs.txt': 'my settings',
      'liveries/Old/wing.png': 'png',
      'liveries/Shipped/wing.png': 'new shipped',
    });
    expect(readTree(result?.backupPath ?? '')).toEqual({
      'Bird_prefs.txt': 'my settings',
      'liveries/Old/wing.png': 'png',
      'liveries/Shipped/wing.png': 'old shipped',
    });
  });

  it('clean-installs navdata without touching other providers in Custom Data', async () => {
    tree(path.join(xplane, 'Custom Data'), {
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2410' }),
      'earth_nav.dat': 'old nav',
      'GNS430/navdata/cycle.json': 'other provider',
    });
    const zip = await archive('Nav.zip', {
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2411' }),
      'earth_nav.dat': 'new nav',
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const [task] = manager.prepareInstallTasks([analyzed.value[0]]);
    if (!task) throw new Error('no task');
    task.installMode = 'clean';
    const installed = await manager.install([task]);
    if (!installed.ok) throw new Error(installed.error.code);
    const result = installed.value[0];
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Custom Data'))).toEqual({
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2411' }),
      'earth_nav.dat': 'new nav',
      'GNS430/navdata/cycle.json': 'other provider',
    });
    expect(readTree(result?.backupPath ?? '')).toEqual({
      'cycle.json': JSON.stringify({ name: 'X-Plane 12', cycle: '2410' }),
      'earth_nav.dat': 'old nav',
    });
  });

  it('installs a byte-split zip from its volumes without joining them', async () => {
    const big = 'y'.repeat(40_000);
    const first = await archive('Split.zip', { 'Split/split.acf': big }, [
      '-v10k',
      '-tzip',
      '-mx0',
    ]);
    expect(fs.existsSync(`${first}.003`)).toBe(true);
    const manager = new InstallerManager(xplane);
    const { item } = await installFirst(manager, `${first}.002`);
    expect(item.addonType).toBe('Aircraft');
    expect(item.displayName).toBe('Split');
    expect(readTree(path.join(xplane, 'Aircraft', 'Split'))['split.acf']).toBe(big);
  });

  it('installs an encrypted byte-split zip', async () => {
    const big = 'z'.repeat(40_000);
    const first = await archive('Vault.zip', { 'Vault/vault.acf': big }, [
      '-v10k',
      '-tzip',
      '-mx0',
      '-pletmein',
    ]);
    const manager = new InstallerManager(xplane);
    const noPassword = await manager.analyze([`${first}.001`]);
    expect(noPassword).toEqual({
      ok: false,
      error: { code: 'PASSWORD_REQUIRED', path: `${first}.001` },
    });
    await installFirst(manager, `${first}.001`, { [`${first}.001`]: 'letmein' });
    expect(readTree(path.join(xplane, 'Aircraft', 'Vault'))['vault.acf']).toBe(big);
  });

  it('keeps an aircraft an aircraft when a livery icon sits at the archive root', async () => {
    const zip = await archive('Bird.zip', { 'Bird_icon11.png': 'png', 'Bird/bird.acf': 'acf' });
    const analyzed = await new InstallerManager(xplane).analyze([zip]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    expect(analyzed.value.map((i) => i.addonType)).toEqual(['Aircraft']);
  });

  it('never rolls back a config file the new version ships', async () => {
    tree(path.join(xplane, 'Aircraft', 'Bird'), {
      'bird.acf': 'old',
      'skunkcrafts_updater.cfg': 'version|1.0.0',
      'Bird_prefs.txt': 'mine',
    });
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'new',
      'Bird/skunkcrafts_updater.cfg': 'version|2.0.0',
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const [task] = manager.prepareInstallTasks([analyzed.value[0]]);
    if (!task) throw new Error('no task');
    task.installMode = 'clean';
    const installed = await manager.install([task]);
    if (!installed.ok) throw new Error(installed.error.code);
    expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
      'bird.acf': 'new',
      'skunkcrafts_updater.cfg': 'version|2.0.0',
      'Bird_prefs.txt': 'mine',
    });
  });

  it('says a drop was a folder, whatever is inside', async () => {
    const inner = await archive('Plane.zip', { 'Plane/plane.acf': 'acf' });
    const folder = path.join(dir, 'Downloads');
    fs.mkdirSync(folder);
    fs.copyFileSync(inner, path.join(folder, 'Plane.zip'));
    const analyzed = await new InstallerManager(xplane).analyze([folder]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    expect(analyzed.value[0]).toMatchObject({ archiveFormat: 'zip', sourceFormat: 'folder' });
  });

  it('finds every add-on in an archive laid out like the X-Plane folder', async () => {
    const zip = await archive('Bundle.zip', {
      'Aircraft/Bird/bird.acf': 'acf',
      'Resources/plugins/Tool/64/win.xpl': 'xpl',
      'Custom Scenery/KSEA/Earth nav data/apt.dat': 'apt',
      'Custom Scenery/KSEA/Earth nav data/+40-130/+47-123.dsf': 'dsf',
      'Resources/plugins/FlyWithLua/Scripts/hello.lua': 'lua',
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    const found = analyzed.value.map((i) => [i.addonType, i.displayName, i.archiveInternalRoot]);
    expect(found).toEqual(
      expect.arrayContaining([
        ['Aircraft', 'Bird', 'Aircraft/Bird/'],
        ['Plugin', 'Tool', 'Resources/plugins/Tool/'],
        ['Scenery', 'KSEA', 'Custom Scenery/KSEA/'],
        ['LuaScript', 'Scripts', 'Resources/plugins/FlyWithLua/Scripts/'],
      ])
    );
    expect(found).toHaveLength(4);

    const tasks = manager.prepareInstallTasks(analyzed.value);
    const installed = await manager.install(tasks);
    if (!installed.ok) throw new Error(installed.error.code);
    expect(installed.value.every((r) => r.success)).toBe(true);
    expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({ 'bird.acf': 'acf' });
    expect(readTree(path.join(xplane, 'Resources', 'plugins', 'Tool'))).toEqual({
      '64/win.xpl': 'xpl',
    });
    expect(readTree(path.join(xplane, 'Resources', 'plugins', 'FlyWithLua', 'Scripts'))).toEqual({
      'hello.lua': 'lua',
    });
  });

  // X-DISPATCH-9G: P_Profile_v3.14.zip was detected as a script, then refused as
  // "noLua" because the root was the archive's top folder, two above the script.
  it('installs a script from the folder that holds it, with its own files', async () => {
    fs.mkdirSync(path.join(xplane, 'Resources', 'plugins', 'FlyWithLua', 'Scripts'), {
      recursive: true,
    });
    const zip = await archive('P_Profile_v3.14.zip', {
      'P_Profile_v3.14/FlyWithLua/Scripts/p_profile.lua': 'lua',
      'P_Profile_v3.14/FlyWithLua/Scripts/p_profile/sounds/beep.wav': 'wav',
      'P_Profile_v3.14/README.txt': 'readme',
    });
    const { item, result } = await installFirst(new InstallerManager(xplane), zip);
    expect(item.addonType).toBe('LuaScript');
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Resources', 'plugins', 'FlyWithLua', 'Scripts'))).toEqual({
      'p_profile.lua': 'lua',
      'p_profile/sounds/beep.wav': 'wav',
    });
  });

  it('analyzes several dropped files as one drop', async () => {
    const a = await archive('A.zip', { 'A/a.acf': 'acf' });
    const b = await archive('B.7z', { 'B/64/b.xpl': 'xpl' });
    const analyzed = await new InstallerManager(xplane).analyze([a, b]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    expect(analyzed.value.map((i) => i.displayName)).toEqual(['A', 'B']);
  });

  it('warns when a scenery needs a library that is not installed', async () => {
    const tile = buildDsf({
      objects: ['objects/tower.obj', 'opensceneryx/objects/car.obj'],
      polygons: ['lib/airport/pavement/asphalt.pol'],
    });
    const src = fs.mkdtempSync(path.join(dir, 'ksea-'));
    tree(src, { 'KSEA/objects/tower.obj': 'obj', 'KSEA/Earth nav data/apt.dat': 'A' });
    fs.mkdirSync(path.join(src, 'KSEA', 'Earth nav data', '+40-130'));
    fs.writeFileSync(path.join(src, 'KSEA', 'Earth nav data', '+40-130', '+47-123.dsf'), tile);
    const zip = path.join(dir, 'KSEA.zip');
    execFileSync(await sevenZip(), ['a', '-y', zip, '.'], { cwd: src, stdio: 'ignore' });
    tree(path.join(xplane, 'Resources', 'default scenery', 'sim objects'), {
      'library.txt': 'EXPORT lib/airport/pavement/asphalt.pol a.pol',
    });

    const analyzed = await new InstallerManager(xplane).analyze([zip]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    expect(analyzed.value[0]?.addonType).toBe('Scenery');
    expect(analyzed.value[0]?.warnings).toEqual([
      { code: 'MISSING_LIBRARIES', params: { libraries: 'opensceneryx', count: 1 } },
    ]);

    tree(path.join(xplane, 'Custom Scenery', 'OpenSceneryX'), {
      'library.txt': 'EXPORT opensceneryx/objects/car.obj car.obj',
    });
    const again = await new InstallerManager(xplane).analyze([zip]);
    if (!again.ok) throw new Error(again.error.code);
    expect(again.value[0]?.warnings).toEqual([]);
  });

  it('stages beside the X-Plane folder, leaves nothing behind and verifies every file', async () => {
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'acf',
      'Bird/objects/wing.obj': 'obj',
      'Bird/liveries/Red/wing.png': 'png',
    });
    const manager = new InstallerManager(xplane);
    const { result } = await installFirst(manager, zip);
    expect(result?.success).toBe(true);
    expect(result?.verificationStats).toEqual({
      totalFiles: 3,
      verifiedFiles: 3,
      failedFiles: 0,
      skippedFiles: 0,
    });
    const leftovers = fs
      .readdirSync(xplane)
      .concat(fs.readdirSync(path.join(xplane, 'Aircraft')))
      .filter((name) => name.startsWith('.xdispatch-'));
    expect(leftovers).toEqual([]);
  });

  it('still installs when the staging folder sits on another drive', async () => {
    const zip = await archive('Bird.zip', { 'Bird/bird.acf': 'acf', 'Bird/wing.obj': 'obj' });
    const realRename = fs.promises.rename.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
    });
    try {
      const manager = new InstallerManager(xplane);
      const { result } = await installFirst(manager, zip);
      expect(result?.success).toBe(true);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
        'bird.acf': 'acf',
        'wing.obj': 'obj',
      });
      const leftovers = fs
        .readdirSync(path.join(xplane, 'Aircraft'))
        .filter((name) => name.startsWith('.xdispatch-'));
      expect(leftovers).toEqual([]);
    } finally {
      spy.mockRestore();
      await realRename;
    }
  });

  it('skips AppleDouble resource forks like any other packaging junk', async () => {
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'acf',
      'Bird/._bird.acf': 'fork',
      'Bird/objects/._wing.obj': 'fork',
      'Bird/objects/wing.obj': 'obj',
    });
    const manager = new InstallerManager(xplane);
    const { result } = await installFirst(manager, zip);
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
      'bird.acf': 'acf',
      'objects/wing.obj': 'obj',
    });
  });

  it('puts back a file that went missing in the move', async () => {
    const zip = await archive('Bird.zip', {
      'Bird/bird.acf': 'acf',
      'Bird/objects/wing.obj': 'obj',
    });
    const realRename = fs.promises.rename.bind(fs.promises);
    const spy = vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async (src, dst) => {
      await realRename(src, dst);
      // A file lost between staging and the final folder
      fs.rmSync(path.join(String(dst), 'objects', 'wing.obj'));
    });
    try {
      const manager = new InstallerManager(xplane);
      const { result } = await installFirst(manager, zip);
      expect(result?.success).toBe(true);
      expect(result?.verificationStats?.verifiedFiles).toBe(2);
      expect(readTree(path.join(xplane, 'Aircraft', 'Bird'))).toEqual({
        'bird.acf': 'acf',
        'objects/wing.obj': 'obj',
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('reports progress that only ever grows and ends at the total', async () => {
    // Random bytes: repeated text compresses so well it trips the zip-bomb guard
    const noise = (n: number) => crypto.randomBytes(n).toString('base64').slice(0, n);
    const zip = await archive('Many.zip', {
      'Many/many.acf': noise(30_000),
      'Many/objects/b.obj': noise(20_000),
      'Many/objects/c.obj': noise(10_000),
      'Many/liveries/d/d.png': noise(5_000),
    });
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const tasks = manager.prepareInstallTasks([analyzed.value[0]]);
    const seen: number[] = [];
    const installed = await manager.install(tasks, {
      onProgress: (p) => seen.push(p.bytesProcessed),
    });
    expect(installed.ok).toBe(true);
    expect(seen.length).toBeGreaterThan(1);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1] ?? 0);
    }
    expect(seen[seen.length - 1]).toBe(tasks[0]?.estimatedSize);
  });
});

describe('InstallerManager — scenery variants', () => {
  const files = {
    'EGLL/Earth nav data/apt.dat': 'I\n1000 Version\n1 10 0 0 EGLL Base\n99\n',
    'EGLL/Earth nav data/+50-001/+51-001.dsf': 'base tile',
    'EGLL/Options/No trees/Earth nav data/+50-001/+51-001.dsf': 'tile without trees',
    'EGLL/Options/No trees/readme.txt': 'docs',
  };

  it('lists the options and installs the package as shipped without them', async () => {
    const zip = await archive('EGLL.zip', files);
    const manager = new InstallerManager(xplane);
    const { item, result } = await installFirst(manager, zip);
    expect(item.variants?.map((v) => v.name)).toEqual(['No trees']);
    expect(result?.success).toBe(true);
    expect(readTree(path.join(xplane, 'Custom Scenery', 'EGLL'))).toEqual({
      'Earth nav data/apt.dat': files['EGLL/Earth nav data/apt.dat'],
      'Earth nav data/+50-001/+51-001.dsf': 'base tile',
    });
  });

  it('lays the chosen option over the base files and verifies the result', async () => {
    const zip = await archive('EGLL.zip', files);
    const manager = new InstallerManager(xplane);
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok || !analyzed.value[0]) throw new Error('nothing detected');
    const [task] = manager.prepareInstallTasks([analyzed.value[0]]);
    if (!task) throw new Error('no task');
    task.variant = task.variants?.[0]?.root;
    const installed = await manager.install([task]);
    if (!installed.ok) throw new Error(installed.error.code);
    expect(installed.value[0]?.success).toBe(true);
    expect(installed.value[0]?.verificationStats?.failedFiles).toBe(0);
    expect(readTree(path.join(xplane, 'Custom Scenery', 'EGLL'))).toEqual({
      'Earth nav data/apt.dat': files['EGLL/Earth nav data/apt.dat'],
      'Earth nav data/+50-001/+51-001.dsf': 'tile without trees',
    });
  });
});

describe('InstallerManager — install locations and links', () => {
  const pack = { 'Earth nav data/+40-130/+47-123.dsf': 'dsf', 'Earth nav data/apt.dat': 'apt' };
  let drive: string;

  beforeEach(() => {
    fs.mkdirSync(path.join(xplane, 'Custom Scenery'));
    drive = path.join(dir, 'D', 'Scenery');
    fs.mkdirSync(drive, { recursive: true });
  });

  async function installScenery(
    files: Record<string, string>,
    change: Partial<InstallTask> = {},
    locations = [{ id: 'd', path: drive }]
  ) {
    const manager = new InstallerManager(xplane);
    const folder = tree(path.join(dir, 'drop', 'KSEA Seattle'), files);
    const analyzed = await manager.analyze([folder]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    const [task] = manager.prepareInstallTasks(analyzed.value);
    if (!task) throw new Error('no task');
    const installed = await manager.install([{ ...task, ...change }], { locations });
    if (!installed.ok) throw new Error(installed.error.code);
    return { task, result: installed.value[0] };
  }

  const linkPath = () => path.join(xplane, 'Custom Scenery', 'KSEA Seattle');

  it('installs into the chosen location and links it into Custom Scenery', async () => {
    const { result } = await installScenery(pack, { locationId: 'd' });
    expect(result?.errorCode).toBeUndefined();
    expect(result?.success).toBe(true);
    expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(linkPath())).toBe(fs.realpathSync(path.join(drive, 'KSEA Seattle')));
    expect(readTree(path.join(drive, 'KSEA Seattle'))).toEqual(pack);
    expect(readTree(linkPath())).toEqual(pack);
    // No staging or test folders are left on either side.
    expect(fs.readdirSync(drive)).toEqual(['KSEA Seattle']);
    expect(fs.readdirSync(path.join(xplane, 'Custom Scenery'))).toEqual(['KSEA Seattle']);
    expect(fs.readdirSync(xplane)).toEqual(['Custom Scenery']);
  });

  it('fails without extracting when the location is not connected', async () => {
    const { result } = await installScenery(pack, { locationId: 'd' }, [
      { id: 'd', path: path.join(dir, 'unplugged') },
    ]);
    expect(result).toMatchObject({ success: false, errorCode: 'LOCATION_UNAVAILABLE' });
    expect(fs.existsSync(linkPath())).toBe(false);
  });

  it('fails on a location that is no longer in the list instead of installing elsewhere', async () => {
    const { result } = await installScenery(pack, { locationId: 'removed' });
    expect(result).toMatchObject({ success: false, errorCode: 'LOCATION_UNAVAILABLE' });
    expect(fs.existsSync(linkPath())).toBe(false);
  });

  it('takes the pack back out of the location when the link cannot be made', async () => {
    const symlink = fs.promises.symlink.bind(fs.promises);
    let calls = 0;
    // The first link is the test before extraction; the second is the real one.
    vi.spyOn(fs.promises, 'symlink').mockImplementation(async (...args) => {
      calls += 1;
      if (calls > 1) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return symlink(...args);
    });
    const { result } = await installScenery(pack, { locationId: 'd' });
    vi.restoreAllMocks();
    expect(result).toMatchObject({ success: false, errorCode: 'LINK_FAILED' });
    expect(fs.readdirSync(drive)).toEqual([]);
    expect(fs.existsSync(linkPath())).toBe(false);
  });

  it('updates a pack through the link the pilot made and leaves the link alone', async () => {
    const real = path.join(dir, 'E', 'Seattle on E');
    tree(real, { 'Earth nav data/apt.dat': 'old apt', 'my notes.txt': 'mine' });
    fs.symlinkSync(real, linkPath(), 'dir');

    const { task, result } = await installScenery(pack, { locationId: 'd' });
    expect(task).toMatchObject({ conflictExists: true, linkedElsewhere: true });
    expect(result?.success).toBe(true);
    expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
    expect(readTree(real)).toEqual({ ...pack, 'my notes.txt': 'mine' });
    expect(fs.readdirSync(drive)).toEqual([]);
  });

  it('keeps the link on a clean install: the folder it points to is replaced', async () => {
    const real = path.join(dir, 'E', 'Seattle on E');
    tree(real, { 'Earth nav data/apt.dat': 'old apt', 'stale.obj': 'stale' });
    fs.symlinkSync(real, linkPath(), 'dir');

    const { result } = await installScenery(pack, { installMode: 'clean' });
    expect(result?.success).toBe(true);
    expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
    expect(readTree(real)).toEqual(pack);
  });

  it('updates a pack through a Windows shortcut instead of making a second copy', async () => {
    const real = path.join(dir, 'E', 'KSEA Seattle');
    tree(real, { 'Earth nav data/apt.dat': 'old apt' });
    fs.writeFileSync(`${linkPath()}.lnk`, buildMinimalLnk(real, 'ascii'));

    const { task, result } = await installScenery(pack, { locationId: 'd' });
    expect(task).toMatchObject({ conflictExists: true, linkedElsewhere: true });
    expect(result?.success).toBe(true);
    expect(readTree(real)).toEqual(pack);
    expect(fs.existsSync(linkPath())).toBe(false);
    expect(fs.existsSync(`${linkPath()}.lnk`)).toBe(true);
    expect(fs.readdirSync(drive)).toEqual([]);
  });

  it('stops at a link whose drive is not connected and leaves it in place', async () => {
    fs.symlinkSync(path.join(dir, 'unplugged', 'KSEA'), linkPath(), 'dir');
    const { result } = await installScenery(pack);
    expect(result).toMatchObject({ success: false, errorCode: 'LINK_TARGET_MISSING' });
    expect(fs.lstatSync(linkPath()).isSymbolicLink()).toBe(true);
  });

  it('ignores a location for anything but scenery', async () => {
    const manager = new InstallerManager(xplane);
    const zip = await archive('Bird.zip', { 'Bird/bird.acf': 'acf' });
    const analyzed = await manager.analyze([zip]);
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    const [task] = manager.prepareInstallTasks(analyzed.value);
    if (!task) throw new Error('no task');
    const installed = await manager.install([{ ...task, locationId: 'd' }], {
      locations: [{ id: 'd', path: drive }],
    });
    if (!installed.ok) throw new Error(installed.error.code);
    expect(installed.value[0]?.success).toBe(true);
    expect(fs.lstatSync(path.join(xplane, 'Aircraft', 'Bird')).isDirectory()).toBe(true);
    expect(fs.readdirSync(drive)).toEqual([]);
  });
});
