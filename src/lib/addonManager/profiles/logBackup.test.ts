import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backupXPlaneLog } from './logBackup';
import { backupPreferences } from './preferences';

let xp: string;
beforeEach(() => {
  xp = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-logs-'));
});
afterEach(() => fs.rmSync(xp, { recursive: true, force: true }));

describe('backupXPlaneLog', () => {
  it('copies the log once and keeps the newest ten', () => {
    expect(backupXPlaneLog(xp)).toBeNull();
    const log = path.join(xp, 'Log.txt');
    for (let i = 0; i < 12; i++) {
      fs.writeFileSync(log, `session ${i}`);
      fs.utimesSync(log, new Date(2026, 0, 1 + i), new Date(2026, 0, 1 + i));
      expect(backupXPlaneLog(xp)).not.toBeNull();
    }
    expect(backupXPlaneLog(xp)).toBeNull();
    const kept = fs.readdirSync(path.join(xp, 'Output', 'log_backups')).sort();
    expect(kept).toHaveLength(10);
    expect(fs.readFileSync(path.join(xp, 'Output', 'log_backups', kept[9]!), 'utf-8')).toBe(
      'session 11'
    );
  });
});

describe('backupPreferences', () => {
  it('copies the preferences folder and keeps the newest five', async () => {
    expect(await backupPreferences(xp, 0)).toBeNull();
    const prefs = path.join(xp, 'Output', 'preferences');
    fs.mkdirSync(prefs, { recursive: true });
    fs.writeFileSync(path.join(prefs, 'X-Plane.prf'), 'a');
    for (let day = 1; day <= 7; day++) {
      await backupPreferences(xp, Date.UTC(2026, 0, day));
    }
    const kept = fs.readdirSync(path.join(xp, 'Output', 'preferences_backups')).sort();
    expect(kept).toHaveLength(5);
    expect(kept[0]).toContain('2026-01-03');
  });
});
