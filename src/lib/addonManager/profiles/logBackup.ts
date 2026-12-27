/**
 * X-Plane overwrites `Log.txt` at every start, so the log of a session that went wrong is
 * gone by the time anyone asks for it. A copy is kept before each launch.
 */
import * as fs from 'fs';
import * as path from 'path';

const BACKUP_FOLDER = 'log_backups';
const MAX_BACKUPS = 10;

/**
 * Copy the last session's `Log.txt` to `Output/log_backups`, named by when it was last
 * written, and keep the newest ten. Returns the copy's path, or null when there was no log
 * or this one is already kept. Never throws: a launch does not wait on a log.
 */
export function backupXPlaneLog(xplanePath: string): string | null {
  try {
    const logPath = path.join(xplanePath, 'Log.txt');
    const stat = fs.statSync(logPath);
    if (!stat.isFile() || stat.size === 0) return null;
    const backups = path.join(xplanePath, 'Output', BACKUP_FOLDER);
    const stamp = stat.mtime.toISOString().replace(/[:.]/g, '-');
    const target = path.join(backups, `Log_${stamp}.txt`);
    if (fs.existsSync(target)) return null;
    fs.mkdirSync(backups, { recursive: true });
    fs.copyFileSync(logPath, target);
    const kept = fs
      .readdirSync(backups)
      .filter((name) => name.startsWith('Log_') && name.endsWith('.txt'))
      .sort()
      .reverse();
    for (const name of kept.slice(MAX_BACKUPS)) fs.unlinkSync(path.join(backups, name));
    return target;
  } catch {
    return null;
  }
}
