import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readDisabledFlag, syncUpdaterCfg, withDisabledFlag } from './updaterCfg';

let root: string;
let addon: string;
let cfg: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-skunk-'));
  addon = path.join(root, 'Aircraft', 'B738');
  cfg = path.join(addon, 'skunkcrafts_updater.cfg');
  fs.mkdirSync(addon, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('withDisabledFlag', () => {
  it('adds the line when missing and replaces it when present, keeping line endings', () => {
    expect(withDisabledFlag('module|x\r\nversion|1', true)).toBe(
      'module|x\r\nversion|1\r\ndisabled|true\r\n'
    );
    expect(withDisabledFlag('module|x\ndisabled|true\nversion|1\n', false)).toBe(
      'module|x\ndisabled|false\nversion|1\n'
    );
    expect(readDisabledFlag('disabled|TRUE')).toBe(true);
    expect(readDisabledFlag('module|x')).toBe(false);
  });
});

describe('syncUpdaterCfg', () => {
  it('pauses the updater with the add-on and resumes it after', () => {
    fs.writeFileSync(cfg, 'module|x\nversion|1\n');
    syncUpdaterCfg(root, addon, false);
    expect(readDisabledFlag(fs.readFileSync(cfg, 'utf-8'))).toBe(true);
    syncUpdaterCfg(root, addon, true);
    expect(readDisabledFlag(fs.readFileSync(cfg, 'utf-8'))).toBe(false);
  });

  it('leaves an add-on the pilot paused themselves paused', () => {
    fs.writeFileSync(cfg, 'module|x\ndisabled|true\n');
    syncUpdaterCfg(root, addon, false);
    syncUpdaterCfg(root, addon, true);
    expect(readDisabledFlag(fs.readFileSync(cfg, 'utf-8'))).toBe(true);
  });

  it('does nothing for an add-on without the updater', () => {
    syncUpdaterCfg(root, addon, false);
    expect(fs.existsSync(cfg)).toBe(false);
  });
});
