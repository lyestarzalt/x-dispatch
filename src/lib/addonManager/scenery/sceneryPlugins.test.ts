import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanSceneryFolder } from './folderScanner';
import { testPack } from './packFixture';
import {
  isLivingSceneryFile,
  packsUsing,
  sceneryPluginOf,
  sceneryPluginState,
} from './sceneryPlugins';

describe('isLivingSceneryFile', () => {
  it('knows the version 2 file and the older one, in any case', () => {
    expect(isLivingSceneryFile('package.lst.xml')).toBe(true);
    expect(isLivingSceneryFile('Init.lst')).toBe(true);
    expect(isLivingSceneryFile('init.lst')).toBe(true);
    expect(isLivingSceneryFile('Objects.lst')).toBe(false);
    expect(isLivingSceneryFile('package.xml')).toBe(false);
  });
});

describe('scanSceneryFolder', () => {
  let pack: string;
  beforeEach(() => {
    pack = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-lst-'));
  });
  afterEach(() => fs.rmSync(pack, { recursive: true, force: true }));

  it('marks a pack Living Scenery Technology animates', async () => {
    fs.writeFileSync(path.join(pack, 'Init.lst'), '');
    expect((await scanSceneryFolder(pack)).hasLivingScenery).toBe(true);
  });

  it('leaves a pack without the file unmarked, and one with it in a subfolder', async () => {
    fs.mkdirSync(path.join(pack, 'docs'));
    fs.writeFileSync(path.join(pack, 'docs', 'package.lst.xml'), '');
    fs.writeFileSync(path.join(pack, 'Objects.lst'), '');
    expect((await scanSceneryFolder(pack)).hasLivingScenery).toBeUndefined();
  });
});

describe('sceneryPluginOf', () => {
  it('knows the plugins by their folder', () => {
    expect(sceneryPluginOf('Living Scenery Technology')).toBe('lst');
    expect(sceneryPluginOf('openSAM')).toBe('sam');
    expect(sceneryPluginOf('SAM3')).toBe('sam');
    expect(sceneryPluginOf('FlyWithLua')).toBeNull();
    expect(sceneryPluginOf('SAM_Library')).toBeNull();
  });
});

describe('packsUsing', () => {
  it('lists the packs a plugin animates', () => {
    const train = testPack('Trains');
    train.classification.hasLivingScenery = true;
    const gates = testPack('EGLL');
    gates.classification.hasSamXml = true;
    const plain = testPack('Alps');
    expect(packsUsing('lst', [train, gates, plain])).toEqual([train]);
    expect(packsUsing('sam', [train, gates, plain])).toEqual([gates]);
  });
});

describe('sceneryPluginState', () => {
  it('tells installed and on from switched off and from absent', () => {
    const lst = 'Living Scenery Technology';
    expect(sceneryPluginState('lst', [])).toBe('missing');
    expect(sceneryPluginState('lst', [{ folderName: 'openSAM', enabled: true }])).toBe('missing');
    expect(sceneryPluginState('lst', [{ folderName: lst, enabled: false }])).toBe('off');
    expect(sceneryPluginState('lst', [{ folderName: lst, enabled: true }])).toBe('on');
  });
});
