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

    expect(result).toEqual({ ok: true, value: { wasSymlink: false } });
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
