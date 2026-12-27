/**
 * Preferences sets: whole copies of X-Plane's `Output/preferences` folder, kept in the app's
 * data folder and copied back on request. One set for VR and one for a monitor, or a clean
 * set to go back to when settings have drifted. Main process only.
 */
import * as fs from 'fs';
import * as path from 'path';

const SETS_FOLDER = 'preference-sets';
const BACKUP_FOLDER = 'preferences_backups';
/** Copies of the live preferences kept from before a swap or a launch. */
const MAX_BACKUPS = 5;

export function preferencesDir(xplanePath: string): string {
  return path.join(xplanePath, 'Output', 'preferences');
}

function setDir(appDataPath: string, id: string): string {
  return path.join(appDataPath, SETS_FOLDER, id);
}

async function countFiles(dir: string): Promise<number> {
  let count = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) count += await countFiles(path.join(dir, entry.name));
    else if (entry.isFile()) count++;
  }
  return count;
}

/** Copy the live preferences into a new set. Returns the files copied; 0 when there are none. */
export async function storePreferenceSet(
  xplanePath: string,
  appDataPath: string,
  id: string
): Promise<number> {
  const source = preferencesDir(xplanePath);
  if ((await countFiles(source)) === 0) return 0;
  const target = setDir(appDataPath, id);
  await fs.promises.mkdir(target, { recursive: true });
  await fs.promises.cp(source, target, { recursive: true, force: true });
  return countFiles(target);
}

/** True when the set's files are still on disk. */
export function preferenceSetExists(appDataPath: string, id: string): boolean {
  return fs.existsSync(setDir(appDataPath, id));
}

/**
 * Copy a set over the live preferences, after keeping the live ones in
 * `Output/preferences_backups`. Files the set does not hold are left in place, so a plugin
 * that added its own settings file since keeps it.
 */
export async function applyPreferenceSet(
  xplanePath: string,
  appDataPath: string,
  id: string,
  now: number
): Promise<void> {
  const live = preferencesDir(xplanePath);
  await backupPreferences(xplanePath, now);
  await fs.promises.mkdir(live, { recursive: true });
  await fs.promises.cp(setDir(appDataPath, id), live, { recursive: true, force: true });
}

/**
 * Keep a copy of the live preferences in `Output/preferences_backups` (the newest five stay).
 * Returns the copy's path, or null when there was nothing to copy. Never throws.
 */
export async function backupPreferences(xplanePath: string, now: number): Promise<string | null> {
  try {
    const live = preferencesDir(xplanePath);
    if ((await countFiles(live)) === 0) return null;
    const backups = path.join(xplanePath, 'Output', BACKUP_FOLDER);
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    const target = path.join(backups, `preferences_${stamp}`);
    await fs.promises.mkdir(backups, { recursive: true });
    await fs.promises.cp(live, target, { recursive: true });
    await pruneBackups(backups);
    return target;
  } catch {
    return null;
  }
}

async function pruneBackups(backups: string): Promise<void> {
  try {
    const names = (await fs.promises.readdir(backups))
      .filter((name) => name.startsWith('preferences_'))
      .sort()
      .reverse();
    for (const name of names.slice(MAX_BACKUPS)) {
      await fs.promises.rm(path.join(backups, name), { recursive: true, force: true });
    }
  } catch {
    // Old backups left behind cost disk space, nothing else.
  }
}

export async function removePreferenceSet(appDataPath: string, id: string): Promise<void> {
  await fs.promises.rm(setDir(appDataPath, id), { recursive: true, force: true });
}
