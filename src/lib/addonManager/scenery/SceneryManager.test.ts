import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildMinimalLnk } from '@/lib/utils/buildLnkFixture';
import { buildDsf } from '../core/dsfFixture';
import { SceneryPriority } from '../core/types';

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

const { SceneryManager } = await import('./SceneryManager');

let TMP_ROOT: string;
let xpRoot: string;
let customScenery: string;
let externalDrive: string;

beforeEach(() => {
  TMP_ROOT = path.join(os.tmpdir(), `xd-scenerymgr-${Date.now()}-${Math.random()}`);
  xpRoot = path.join(TMP_ROOT, 'X-Plane 12');
  customScenery = path.join(xpRoot, 'Custom Scenery');
  externalDrive = path.join(TMP_ROOT, 'D-drive', 'X-Plane Scenery');
  fs.mkdirSync(customScenery, { recursive: true });
  fs.mkdirSync(externalDrive, { recursive: true });
  // Required marker file so SceneryManager.analyze accepts an empty INI gracefully.
  fs.writeFileSync(path.join(customScenery, 'scenery_packs.ini'), 'I\n1000 Version\n');
});

afterEach(() => fs.rmSync(TMP_ROOT, { recursive: true, force: true }));

describe('SceneryManager — .lnk shortcut discovery', () => {
  it('treats Heathrow.lnk in Custom Scenery as if Heathrow lived there', async () => {
    // External target folder with a marker so it classifies as a real scenery
    const heathrowTarget = path.join(externalDrive, 'Heathrow');
    fs.mkdirSync(heathrowTarget);
    fs.mkdirSync(path.join(heathrowTarget, 'Earth nav data'));
    fs.writeFileSync(path.join(heathrowTarget, 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');

    // Shortcut points at heathrowTarget
    fs.writeFileSync(
      path.join(customScenery, 'Heathrow.lnk'),
      buildMinimalLnk(heathrowTarget, 'ascii')
    );

    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.analyze();
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const heathrow = result.value.find((e) => e.folderName === 'Heathrow');
    expect(heathrow).toBeDefined();
    expect(heathrow!.fullPath).toBe(heathrowTarget);
    expect(heathrow!.classification.hasEarthNavData).toBe(true);
    expect(heathrow!.classification.hasAptDat).toBe(true);
  });

  it('skips a .lnk whose target does not exist', async () => {
    fs.writeFileSync(
      path.join(customScenery, 'Phantom.lnk'),
      buildMinimalLnk(path.join(externalDrive, 'never-existed'), 'ascii')
    );

    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.analyze();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.find((e) => e.folderName === 'Phantom')).toBeUndefined();
  });

  it('does not duplicate when both Heathrow/ and Heathrow.lnk exist', async () => {
    const realHeathrow = path.join(customScenery, 'Heathrow');
    fs.mkdirSync(realHeathrow);
    fs.mkdirSync(path.join(realHeathrow, 'Earth nav data'));
    fs.writeFileSync(path.join(realHeathrow, 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');

    const altTarget = path.join(externalDrive, 'Heathrow-alt');
    fs.mkdirSync(altTarget);
    fs.writeFileSync(path.join(customScenery, 'Heathrow.lnk'), buildMinimalLnk(altTarget, 'ascii'));

    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.analyze();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const matches = result.value.filter((e) => e.folderName === 'Heathrow');
    expect(matches).toHaveLength(1);
    // The real folder wins (processed first by the loop)
    expect(matches[0]!.fullPath).toBe(realHeathrow);
  });

  it('classifies an INI entry that references a .lnk file using the target', async () => {
    const heathrowTarget = path.join(externalDrive, 'Heathrow-INI');
    fs.mkdirSync(heathrowTarget);
    fs.mkdirSync(path.join(heathrowTarget, 'Earth nav data'));
    fs.writeFileSync(path.join(heathrowTarget, 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');

    fs.writeFileSync(
      path.join(customScenery, 'Heathrow-INI.lnk'),
      buildMinimalLnk(heathrowTarget, 'ascii')
    );

    // Reference the .lnk directly from scenery_packs.ini
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      'I\n1000 Version\nSCENERY_PACK Custom Scenery/Heathrow-INI.lnk/\n'
    );

    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.analyze();
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Exactly one entry — the INI reference shouldn't be duplicated by the
    // dir-walk fallback finding the same .lnk file.
    const matches = result.value.filter(
      (e) => e.folderName === 'Heathrow-INI.lnk' || e.folderName === 'Heathrow-INI'
    );
    expect(matches).toHaveLength(1);
    const entry = matches[0]!;
    expect(entry.folderName).toBe('Heathrow-INI.lnk'); // INI form wins
    // Classification used the resolved target, not the .lnk file
    expect(entry.classification.hasEarthNavData).toBe(true);
    expect(entry.classification.hasAptDat).toBe(true);
  });

  it('still picks up POSIX-symlinked scenery folders (junction regression)', async () => {
    if (process.platform === 'win32') return; // Node symlink creation on Windows requires admin; skip.
    const target = path.join(externalDrive, 'SymlinkTarget');
    fs.mkdirSync(target);
    fs.mkdirSync(path.join(target, 'Earth nav data'));
    fs.writeFileSync(path.join(target, 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');

    const linkPath = path.join(customScenery, 'SymlinkTarget');
    fs.symlinkSync(target, linkPath, 'dir');

    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.analyze();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.value.find((e) => e.folderName === 'SymlinkTarget');
    expect(entry).toBeDefined();
    expect(entry!.classification.hasAptDat).toBe(true);
  });
});

describe('SceneryManager \u2014 missing libraries', () => {
  function pack(name: string, files: Record<string, string | Buffer>) {
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(customScenery, name, ...rel.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
  }

  it('flags a pack whose tiles need a library nobody exports, until it is installed', async () => {
    pack('KSEA', {
      'Earth nav data/+40-130/+47-123.dsf': buildDsf({
        objects: ['objects/tower.obj', 'opensceneryx/objects/car.obj'],
      }),
      'objects/tower.obj': 'obj',
    });
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      'I\n1000 Version\nSCENERY\n\nSCENERY_PACK Custom Scenery/KSEA/\n'
    );

    let result = await new SceneryManager(xpRoot).analyze();
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.find((e) => e.folderName === 'KSEA')?.missingLibraries).toEqual([
      'opensceneryx',
    ]);

    pack('OpenSceneryX', {
      'library.txt': 'A\n800\nLIBRARY\nEXPORT opensceneryx/objects/car.obj car.obj\n',
    });
    result = await new SceneryManager(xpRoot).analyze();
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.find((e) => e.folderName === 'KSEA')?.missingLibraries).toBeUndefined();
  });
});

describe('SceneryManager \u2014 one write at a time', () => {
  it('keeps every toggle when several are sent without waiting', async () => {
    for (const name of ['Alpha', 'Bravo', 'Charlie']) {
      fs.mkdirSync(path.join(customScenery, name));
    }
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      [
        'I',
        '1000 Version',
        'SCENERY',
        '',
        'SCENERY_PACK Custom Scenery/Alpha/',
        'SCENERY_PACK Custom Scenery/Bravo/',
        'SCENERY_PACK Custom Scenery/Charlie/',
        '',
      ].join('\n')
    );
    const manager = new SceneryManager(xpRoot);

    const results = await Promise.all(
      ['Alpha', 'Bravo', 'Charlie'].map((name) => manager.toggle(name))
    );

    expect(results.every((r) => r.ok)).toBe(true);
    const written = fs.readFileSync(path.join(customScenery, 'scenery_packs.ini'), 'utf-8');
    expect(written).toContain('SCENERY_PACK_DISABLED Custom Scenery/Alpha/');
    expect(written).toContain('SCENERY_PACK_DISABLED Custom Scenery/Bravo/');
    expect(written).toContain('SCENERY_PACK_DISABLED Custom Scenery/Charlie/');
  });
});

describe('SceneryManager — delete', () => {
  const ini = () => path.join(customScenery, 'scenery_packs.ini');
  const twoPacks = () => {
    for (const name of ['Alpha', 'Bravo']) fs.mkdirSync(path.join(customScenery, name));
    fs.writeFileSync(
      ini(),
      [
        'I',
        '1000 Version',
        'SCENERY',
        '',
        'SCENERY_PACK Custom Scenery/Alpha/',
        'SCENERY_PACK Custom Scenery/Bravo/',
        '',
      ].join('\n')
    );
  };

  afterEach(() => vi.restoreAllMocks());

  // X-DISPATCH-9S: the delete stopped on a PDF open in a viewer, and the user read
  // "Couldn't write scenery_packs.ini".
  it('names the file another program holds open', async () => {
    twoPacks();
    const pdf = path.join(customScenery, 'Alpha', 'KLGA_CHARTS.pdf');
    vi.spyOn(fs.promises, 'rm').mockRejectedValueOnce(
      Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${pdf}'`), {
        code: 'EBUSY',
        syscall: 'unlink',
        path: pdf,
      })
    );

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatchObject({ code: 'FILE_IN_USE', fileName: 'KLGA_CHARTS.pdf' });
    }
    expect(fs.readFileSync(ini(), 'utf-8')).toContain('Custom Scenery/Alpha/');
  });

  it('calls any other failure a failed delete, not a failed write of the list', async () => {
    twoPacks();
    vi.spyOn(fs.promises, 'rm').mockRejectedValueOnce(new Error('ENOTEMPTY'));

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('DELETE_FAILED');
  });

  // X-DISPATCH-AF: the pack was removed in Finder while the list was open; every
  // delete of it then failed as "folder not found" and the pack stayed listed.
  it('treats a pack already gone from disk as deleted and drops its line', async () => {
    twoPacks();
    fs.rmSync(path.join(customScenery, 'Alpha'), { recursive: true });

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha');

    expect(result).toEqual({ ok: true, value: { wasSymlink: false, filesRemoved: false } });
    const written = fs.readFileSync(ini(), 'utf-8');
    expect(written).not.toContain('Custom Scenery/Alpha/');
    expect(written).toContain('Custom Scenery/Bravo/');
  });

  it('still refuses the default airports line', async () => {
    twoPacks();
    const result = await new SceneryManager(xpRoot).deleteScenery('*GLOBAL_AIRPORTS*');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FOLDER_NOT_FOUND');
  });

  it('reports a list that could not be written after the folder went', async () => {
    twoPacks();
    fs.chmodSync(ini(), 0o444);

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha');

    fs.chmodSync(ini(), 0o644);
    expect(fs.existsSync(path.join(customScenery, 'Alpha'))).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('WRITE_FAILED');
  });
});

describe('SceneryManager — batch enable and tier overrides', () => {
  function airport(name: string) {
    const dir = path.join(customScenery, name, 'Earth nav data');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'apt.dat'), 'I\n1000 Version\n1 10 0 0 EGLL Test\n99\n');
  }

  it('switches several packs in one write and reports the ones that changed', async () => {
    for (const name of ['A', 'B', 'C']) airport(name);
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      'I\n1000 Version\nSCENERY\n\nSCENERY_PACK Custom Scenery/A/\nSCENERY_PACK Custom Scenery/B/\nSCENERY_PACK_DISABLED Custom Scenery/C/\n'
    );
    const manager = new SceneryManager(xpRoot);
    const result = await manager.setEnabled(['A', 'C'], false);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.map((e) => e.folderName)).toEqual(['A']);
    const ini = fs.readFileSync(path.join(customScenery, 'scenery_packs.ini'), 'utf8');
    expect(ini).toContain('SCENERY_PACK_DISABLED Custom Scenery/A/');
    expect(ini).toContain('SCENERY_PACK Custom Scenery/B/');
    expect(ini).toContain('SCENERY_PACK_DISABLED Custom Scenery/C/');
  });

  it('names a pack that is not there instead of writing', async () => {
    airport('A');
    const manager = new SceneryManager(xpRoot);
    const result = await manager.setEnabled(['A', 'Nope'], true);
    expect(result).toEqual({ ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: 'Nope' } });
  });

  it('sorts a pack by the tier the user gave it', async () => {
    airport('Airport');
    const lib = path.join(customScenery, 'Odd');
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, 'readme.txt'), 'nothing recognisable');
    const manager = new SceneryManager(xpRoot);
    const analyzed = await manager.analyze();
    if (!analyzed.ok) throw new Error(analyzed.error.code);
    const byDefault = manager.sort(analyzed.value).map((e) => e.folderName);
    expect(byDefault.indexOf('Odd')).toBeGreaterThan(byDefault.indexOf('Airport'));
    const overridden = manager
      .sort(analyzed.value, { Odd: SceneryPriority.FixedHighPriority })
      .map((e) => e.folderName);
    expect(overridden.indexOf('Odd')).toBeLessThan(overridden.indexOf('Airport'));
  });
});

describe('SceneryManager — delete of linked packs', () => {
  const iniWith = (...names: string[]) =>
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      [
        'I',
        '1000 Version',
        'SCENERY',
        '',
        ...names.map((n) => `SCENERY_PACK Custom Scenery/${n}/`),
        '',
      ].join('\n')
    );
  const packOn = (parent: string, name: string) => {
    const pack = path.join(parent, name);
    fs.mkdirSync(path.join(pack, 'Earth nav data'), { recursive: true });
    fs.writeFileSync(path.join(pack, 'Earth nav data', 'apt.dat'), 'I\n1000 Version\n');
    return pack;
  };

  it('removes a real folder and says its files went', async () => {
    packOn(customScenery, 'Alpha');
    iniWith('Alpha');
    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha', [externalDrive]);
    expect(result).toEqual({ ok: true, value: { wasSymlink: false, filesRemoved: true } });
    expect(fs.existsSync(path.join(customScenery, 'Alpha'))).toBe(false);
  });

  it('removes only the link of a pack the pilot linked from somewhere else', async () => {
    const real = packOn(path.join(TMP_ROOT, 'E-drive'), 'Alpha');
    fs.symlinkSync(real, path.join(customScenery, 'Alpha'), 'dir');
    iniWith('Alpha');

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha', [externalDrive]);

    expect(result).toEqual({ ok: true, value: { wasSymlink: true, filesRemoved: false } });
    expect(fs.existsSync(path.join(customScenery, 'Alpha'))).toBe(false);
    expect(fs.existsSync(path.join(real, 'Earth nav data', 'apt.dat'))).toBe(true);
    expect(fs.readFileSync(path.join(customScenery, 'scenery_packs.ini'), 'utf-8')).not.toContain(
      'Alpha'
    );
  });

  it('removes the link and the pack when the pack sits in an install location', async () => {
    const real = packOn(externalDrive, 'Alpha');
    const neighbour = packOn(externalDrive, 'Bravo');
    fs.symlinkSync(real, path.join(customScenery, 'Alpha'), 'dir');
    iniWith('Alpha');

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha', [externalDrive]);

    expect(result).toEqual({ ok: true, value: { wasSymlink: true, filesRemoved: true } });
    expect(fs.existsSync(path.join(customScenery, 'Alpha'))).toBe(false);
    expect(fs.existsSync(real)).toBe(false);
    expect(fs.existsSync(neighbour)).toBe(true);
    expect(fs.existsSync(externalDrive)).toBe(true);
  });

  it('keeps a pack that sits deeper inside a location than the app installs', async () => {
    const real = packOn(path.join(externalDrive, 'My own folder'), 'Alpha');
    fs.symlinkSync(real, path.join(customScenery, 'Alpha'), 'dir');
    iniWith('Alpha');

    const result = await new SceneryManager(xpRoot).deleteScenery('Alpha', [externalDrive]);

    expect(result).toEqual({ ok: true, value: { wasSymlink: true, filesRemoved: false } });
    expect(fs.existsSync(real)).toBe(true);
  });

  it('never removes the location itself through a link that points at it', async () => {
    packOn(externalDrive, 'Bravo');
    fs.symlinkSync(externalDrive, path.join(customScenery, 'Everything'), 'dir');
    iniWith('Everything');

    await new SceneryManager(xpRoot).deleteScenery('Everything', [externalDrive]);

    expect(fs.existsSync(path.join(externalDrive, 'Bravo'))).toBe(true);
  });

  it('says beforehand what a delete will remove, and changes nothing', async () => {
    packOn(customScenery, 'Real');
    const kept = packOn(path.join(TMP_ROOT, 'E-drive'), 'Kept');
    const managed = packOn(externalDrive, 'Managed');
    fs.symlinkSync(kept, path.join(customScenery, 'Kept'), 'dir');
    fs.symlinkSync(managed, path.join(customScenery, 'Managed'), 'dir');
    iniWith('Real', 'Kept', 'Managed');
    const manager = new SceneryManager(xpRoot);

    expect(await manager.deletePlan('Real', [externalDrive])).toEqual({
      ok: true,
      value: { wasSymlink: false, filesRemoved: true, target: null },
    });
    expect(await manager.deletePlan('Kept', [externalDrive])).toEqual({
      ok: true,
      value: { wasSymlink: true, filesRemoved: false, target: fs.realpathSync(kept) },
    });
    expect(await manager.deletePlan('Managed', [externalDrive])).toEqual({
      ok: true,
      value: { wasSymlink: true, filesRemoved: true, target: fs.realpathSync(managed) },
    });
    expect((await manager.deletePlan('Nope', [externalDrive])).ok).toBe(false);

    for (const name of ['Real', 'Kept', 'Managed']) {
      expect(fs.existsSync(path.join(customScenery, name, 'Earth nav data', 'apt.dat'))).toBe(true);
    }
  });

  it('removes a Windows shortcut and keeps the folder it points to', async () => {
    const real = packOn(path.join(TMP_ROOT, 'E-drive'), 'Heathrow');
    const shortcut = path.join(customScenery, 'Heathrow.lnk');
    fs.writeFileSync(shortcut, buildMinimalLnk(real, 'ascii'));

    const result = await new SceneryManager(xpRoot).deleteScenery('Heathrow', [externalDrive]);

    expect(result).toEqual({ ok: true, value: { wasSymlink: true, filesRemoved: false } });
    expect(fs.existsSync(shortcut)).toBe(false);
    expect(fs.existsSync(path.join(real, 'Earth nav data', 'apt.dat'))).toBe(true);
  });
});

describe('SceneryManager — rename', () => {
  const ini = () => fs.readFileSync(path.join(customScenery, 'scenery_packs.ini'), 'utf-8');
  const pack = (name: string) => {
    fs.mkdirSync(path.join(customScenery, name, 'Earth nav data'), { recursive: true });
    fs.writeFileSync(path.join(customScenery, name, 'Earth nav data', 'apt.dat'), 'I\n');
  };

  beforeEach(() => {
    pack('Alpha');
    pack('Bravo');
    pack('Charlie');
    fs.writeFileSync(
      path.join(customScenery, 'scenery_packs.ini'),
      [
        'I',
        '1000 Version',
        'SCENERY',
        '',
        'SCENERY_PACK Custom Scenery/Alpha/',
        'SCENERY_PACK_DISABLED Custom Scenery/Bravo/',
        'SCENERY_PACK Custom Scenery/Charlie/',
        '',
      ].join('\n')
    );
  });

  it('renames the folder and keeps the line in its place and state', async () => {
    const result = await new SceneryManager(xpRoot).rename('Bravo', 'Bravo v2');
    expect(result.ok).toBe(true);
    expect(fs.existsSync(path.join(customScenery, 'Bravo'))).toBe(false);
    expect(fs.existsSync(path.join(customScenery, 'Bravo v2', 'Earth nav data', 'apt.dat'))).toBe(
      true
    );
    expect(ini()).toBe(
      [
        'I',
        '1000 Version',
        'SCENERY',
        '',
        'SCENERY_PACK Custom Scenery/Alpha/',
        'SCENERY_PACK_DISABLED Custom Scenery/Bravo v2/',
        'SCENERY_PACK Custom Scenery/Charlie/',
        '',
      ].join('\n')
    );
  });

  it('refuses a name another pack carries, and changes nothing', async () => {
    const before = ini();
    const result = await new SceneryManager(xpRoot).rename('Bravo', 'Charlie');
    expect(result).toEqual({ ok: false, error: { code: 'NAME_TAKEN', name: 'Charlie' } });
    expect(fs.existsSync(path.join(customScenery, 'Bravo'))).toBe(true);
    expect(ini()).toBe(before);
  });

  it('refuses a name no file system or X-Plane would take', async () => {
    const mgr = new SceneryManager(xpRoot);
    for (const name of ['a/b', 'CON', 'ends with dot.', ' padded', 'Pack.lnk', '']) {
      expect(await mgr.rename('Bravo', name)).toEqual({
        ok: false,
        error: { code: 'INVALID_NAME', name },
      });
    }
  });

  it('renames a link without touching the folder it leads to', async () => {
    const target = path.join(externalDrive, 'Delta');
    fs.mkdirSync(target);
    fs.symlinkSync(target, path.join(customScenery, 'Delta'), 'dir');
    const result = await new SceneryManager(xpRoot).rename('Delta', 'Delta HD');
    expect(result.ok).toBe(true);
    expect(fs.lstatSync(path.join(customScenery, 'Delta HD')).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(target)).toBe(true);
  });

  it('leaves a shortcut alone', async () => {
    const target = path.join(externalDrive, 'Echo');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(customScenery, 'Echo.lnk'), buildMinimalLnk(target, 'ascii'));
    expect(await new SceneryManager(xpRoot).rename('Echo', 'Echo 2')).toEqual({
      ok: false,
      error: { code: 'NOT_MOVABLE', folderName: 'Echo' },
    });
  });

  it('puts the folder back when the list cannot be written', async () => {
    const mgr = new SceneryManager(xpRoot);
    vi.spyOn(mgr, 'save').mockResolvedValueOnce({
      ok: false,
      error: { code: 'WRITE_FAILED', path: 'ini', reason: 'disk full' },
    });
    const result = await mgr.rename('Bravo', 'Bravo v2');
    expect(result.ok).toBe(false);
    expect(fs.existsSync(path.join(customScenery, 'Bravo'))).toBe(true);
    expect(fs.existsSync(path.join(customScenery, 'Bravo v2'))).toBe(false);
  });
});

describe('SceneryManager — move to an install location and back', () => {
  const tile = (root: string) => path.join(root, 'Earth nav data', '+40+000', '+47+008.dsf');
  const iniPath = () => path.join(customScenery, 'scenery_packs.ini');

  beforeEach(() => {
    fs.mkdirSync(path.dirname(tile(path.join(customScenery, 'Ortho'))), { recursive: true });
    fs.writeFileSync(tile(path.join(customScenery, 'Ortho')), buildDsf());
    fs.writeFileSync(
      iniPath(),
      ['I', '1000 Version', 'SCENERY', '', 'SCENERY_PACK_DISABLED Custom Scenery/Ortho/', ''].join(
        '\n'
      )
    );
  });

  it('moves the files out, leaves a link, and does not touch the list', async () => {
    const before = fs.readFileSync(iniPath(), 'utf-8');
    const mgr = new SceneryManager(xpRoot);
    const result = await mgr.relocate('Ortho', externalDrive, [externalDrive]);
    expect(result).toEqual({
      ok: true,
      value: { path: path.join(externalDrive, 'Ortho'), leftover: null },
    });
    expect(fs.lstatSync(path.join(customScenery, 'Ortho')).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(tile(path.join(externalDrive, 'Ortho')))).toBe(true);
    // X-Plane reads the pack through the link.
    expect(fs.existsSync(tile(path.join(customScenery, 'Ortho')))).toBe(true);
    expect(fs.readFileSync(iniPath(), 'utf-8')).toBe(before);
    expect(fs.readdirSync(externalDrive)).toEqual(['Ortho']);

    const listed = await mgr.analyze({ locationPaths: [externalDrive] });
    const entry = listed.ok ? listed.value.find((e) => e.folderName === 'Ortho') : undefined;
    expect(entry?.storedAt?.location).toBe(fs.realpathSync(externalDrive));
    expect(entry?.plainFolder).toBeUndefined();
  });

  it('brings the files back and drops the link', async () => {
    const mgr = new SceneryManager(xpRoot);
    await mgr.relocate('Ortho', externalDrive, [externalDrive]);
    const result = await mgr.relocate('Ortho', null, [externalDrive]);
    expect(result.ok).toBe(true);
    const inPlace = path.join(customScenery, 'Ortho');
    expect(fs.lstatSync(inPlace).isDirectory()).toBe(true);
    expect(fs.existsSync(tile(inPlace))).toBe(true);
    expect(fs.existsSync(path.join(externalDrive, 'Ortho'))).toBe(false);
    expect(fs.readdirSync(customScenery).sort()).toEqual(['Ortho', 'scenery_packs.ini']);

    const listed = await mgr.analyze();
    const entry = listed.ok ? listed.value.find((e) => e.folderName === 'Ortho') : undefined;
    expect(entry?.plainFolder).toBe(true);
  });

  it('copies across drives, checks the copy, then swaps the folder for a link', async () => {
    const mgr = new SceneryManager(xpRoot);
    // The first rename is the same-drive attempt: answer as another volume would.
    const rename = vi.spyOn(fs.promises, 'rename').mockImplementationOnce(async () => {
      throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
    });
    try {
      const result = await mgr.relocate('Ortho', externalDrive, [externalDrive]);
      expect(result).toEqual({
        ok: true,
        value: { path: path.join(externalDrive, 'Ortho'), leftover: null },
      });
    } finally {
      rename.mockRestore();
    }
    expect(fs.lstatSync(path.join(customScenery, 'Ortho')).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(tile(path.join(externalDrive, 'Ortho')))).toBe(true);
    // No staging or old copy left on either side.
    expect(fs.readdirSync(externalDrive)).toEqual(['Ortho']);
    expect(fs.readdirSync(customScenery).sort()).toEqual(['Ortho', 'scenery_packs.ini']);
  });

  it('refuses when the location already holds a folder of that name', async () => {
    fs.mkdirSync(path.join(externalDrive, 'Ortho'));
    const result = await new SceneryManager(xpRoot).relocate('Ortho', externalDrive, [
      externalDrive,
    ]);
    expect(result).toEqual({ ok: false, error: { code: 'NAME_TAKEN', name: 'Ortho' } });
    expect(fs.lstatSync(path.join(customScenery, 'Ortho')).isDirectory()).toBe(true);
  });

  it('refuses a location whose drive is not there', async () => {
    const gone = path.join(TMP_ROOT, 'unplugged');
    expect(await new SceneryManager(xpRoot).relocate('Ortho', gone, [gone])).toEqual({
      ok: false,
      error: { code: 'LOCATION_UNAVAILABLE', path: gone },
    });
  });

  it('never moves back a pack the pilot linked from a folder of their own', async () => {
    const own = path.join(TMP_ROOT, 'my-scenery', 'Mine');
    fs.mkdirSync(own, { recursive: true });
    fs.symlinkSync(own, path.join(customScenery, 'Mine'), 'dir');
    const result = await new SceneryManager(xpRoot).relocate('Mine', null, [externalDrive]);
    expect(result).toEqual({ ok: false, error: { code: 'NOT_MOVABLE', folderName: 'Mine' } });
    expect(fs.existsSync(own)).toBe(true);
    expect(fs.lstatSync(path.join(customScenery, 'Mine')).isSymbolicLink()).toBe(true);
  });

  it('puts the pack back when the link cannot be made', async () => {
    const mgr = new SceneryManager(xpRoot);
    const symlink = vi
      .spyOn(fs.promises, 'symlink')
      // canLink's own test link succeeds; the real one is refused.
      .mockImplementationOnce(fs.promises.symlink.bind(fs.promises))
      .mockRejectedValue(Object.assign(new Error('not permitted'), { code: 'EPERM' }));
    try {
      const result = await mgr.relocate('Ortho', externalDrive, [externalDrive]);
      expect(result.ok).toBe(false);
    } finally {
      symlink.mockRestore();
    }
    expect(fs.lstatSync(path.join(customScenery, 'Ortho')).isDirectory()).toBe(true);
    expect(fs.existsSync(tile(path.join(customScenery, 'Ortho')))).toBe(true);
    expect(fs.readdirSync(externalDrive)).toEqual([]);
  });
});
