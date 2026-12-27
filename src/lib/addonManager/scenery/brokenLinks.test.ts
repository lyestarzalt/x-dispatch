import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildMinimalLnk } from '@/lib/utils/buildLnkFixture';
import type { ParsedIniEntry } from '../core/types';
import { findBrokenLinks } from './brokenLinks';

let root: string;
let custom: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-links-'));
  custom = path.join(root, 'Custom Scenery');
  fs.mkdirSync(custom);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function line(folderName: string, sceneryPath?: string): ParsedIniEntry {
  return {
    folderName,
    fullPath: sceneryPath ?? path.join(custom, folderName),
    enabled: true,
    isGlobalAirports: false,
    originalLine: `SCENERY_PACK Custom Scenery/${folderName}/`,
    ...(sceneryPath ? { sceneryPath } : {}),
  };
}

describe('findBrokenLinks', () => {
  it('reports a line whose folder is gone and leaves a present one alone', () => {
    fs.mkdirSync(path.join(custom, 'Here'));
    expect(findBrokenLinks(custom, [line('Here'), line('Gone')])).toEqual([
      { kind: 'MISSING_FOLDER', name: 'Gone' },
    ]);
  });

  it('says where a missing folder on another drive was', () => {
    const external = path.join(root, 'D', 'Ortho');
    expect(findBrokenLinks(custom, [line('Ortho', external)])).toEqual([
      { kind: 'MISSING_FOLDER', name: 'Ortho', target: external, external: true },
    ]);
  });

  it('finds a symlink whose target is gone, once', () => {
    const target = path.join(root, 'elsewhere');
    fs.symlinkSync(target, path.join(custom, 'Linked'), 'dir');
    const found = findBrokenLinks(custom, [line('Linked')]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'DEAD_LINK', name: 'Linked' });
  });

  it('finds a Windows shortcut whose target is gone', () => {
    fs.writeFileSync(
      path.join(custom, 'Away.lnk'),
      buildMinimalLnk(path.join(root, 'nowhere'), 'ascii')
    );
    expect(findBrokenLinks(custom, [])).toMatchObject([
      { kind: 'DEAD_SHORTCUT', name: 'Away.lnk' },
    ]);
  });
});
