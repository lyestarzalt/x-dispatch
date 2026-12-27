import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BrowserManager } from '../BrowserManager';
import { isLocked, toggleLock } from './lock';
import { renameAircraft } from './rename';

let xp: string;
let appData: string;
const aircraft = (...parts: string[]) => path.join(xp, 'Aircraft', ...parts);

beforeEach(() => {
  xp = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-rename-'));
  appData = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-rename-data-'));
  fs.mkdirSync(aircraft('Extra', 'Zibo 737'), { recursive: true });
  fs.writeFileSync(aircraft('Extra', 'Zibo 737', 'b738.acf'), '');
  fs.mkdirSync(aircraft('Extra', 'Other'), { recursive: true });
});
afterEach(() => {
  fs.rmSync(xp, { recursive: true, force: true });
  fs.rmSync(appData, { recursive: true, force: true });
});

describe('renameAircraft', () => {
  it('renames the folder where it sits and answers with its new path', () => {
    const result = renameAircraft(xp, path.join('Extra', 'Zibo 737'), 'Zibo 737-800');
    expect(result).toEqual({ ok: true, value: path.join('Extra', 'Zibo 737-800') });
    expect(fs.existsSync(aircraft('Extra', 'Zibo 737-800', 'b738.acf'))).toBe(true);
    expect(fs.existsSync(aircraft('Extra', 'Zibo 737'))).toBe(false);
  });

  it('refuses a name already used beside it', () => {
    expect(renameAircraft(xp, path.join('Extra', 'Zibo 737'), 'Other')).toEqual({
      ok: false,
      error: { code: 'NAME_TAKEN', name: 'Other' },
    });
  });

  it('refuses a name that would move the aircraft or that no system takes', () => {
    for (const name of ['../Zibo', 'a/b', 'NUL', 'Zibo.']) {
      expect(renameAircraft(xp, path.join('Extra', 'Zibo 737'), name)).toEqual({
        ok: false,
        error: { code: 'INVALID_NAME', name },
      });
    }
    expect(fs.existsSync(aircraft('Extra', 'Zibo 737'))).toBe(true);
  });

  it('keeps the aircraft locked under its new name', () => {
    const folder = path.join('Extra', 'Zibo 737');
    toggleLock(appData, 'aircraft', folder);
    const result = new BrowserManager(xp, appData).renameAircraft(folder, 'Zibo');
    expect(result.ok).toBe(true);
    expect(isLocked(appData, 'aircraft', path.join('Extra', 'Zibo'))).toBe(true);
    expect(isLocked(appData, 'aircraft', folder)).toBe(false);
  });
});
