import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { errorMessage } from '@/lib/utils/errors';
import logger from '@/lib/utils/logger';

/** One installed program as Windows lists it in Apps & features. */
export interface UninstallEntry {
  displayName: string;
  installLocation: string;
}

const UNINSTALL_KEYS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

const REG_TIMEOUT_MS = 5_000;

/** Reads `reg query <key> /s` output: entries that have both a name and a folder. */
export function parseUninstallEntries(output: string): UninstallEntry[] {
  const entries: UninstallEntry[] = [];
  let current: Partial<UninstallEntry> = {};
  const flush = () => {
    if (current.displayName && current.installLocation) {
      entries.push({ displayName: current.displayName, installLocation: current.installLocation });
    }
    current = {};
  };
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('HKEY_')) {
      flush();
      continue;
    }
    const value = /^\s+(\S.*?)\s{4}REG_\w+\s{4}(.*)$/.exec(line);
    if (!value) continue;
    const [, name, data] = value;
    if (name === 'DisplayName') current.displayName = data!.trim();
    if (name === 'InstallLocation') current.installLocation = data!.trim();
  }
  flush();
  return entries;
}

/**
 * The program of the first entry whose name matches: in its folder, the `.exe`
 * named like the app, or the only one besides the uninstaller. Null when none fits.
 */
export function installedProgram(
  entries: UninstallEntry[],
  name: RegExp,
  listFolder: (folder: string) => string[]
): string | null {
  for (const entry of entries) {
    if (!name.test(entry.displayName)) continue;
    let files: string[];
    try {
      files = listFolder(entry.installLocation);
    } catch {
      continue;
    }
    const programs = files.filter((f) => /\.exe$/i.test(f) && !/^unins\d*\.exe$/i.test(f));
    const program =
      programs.find((f) => name.test(f)) ?? (programs.length === 1 ? programs[0] : null);
    if (program) return path.win32.join(entry.installLocation, program);
  }
  return null;
}

function queryUninstallKey(key: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', key, '/s'],
      { windowsHide: true, timeout: REG_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        // A key that does not exist (no 32-bit programs) is an error with no output.
        if (err && !stdout) {
          logger.main.info(`companionApps: reg query ${key}: ${errorMessage(err)}`);
        }
        resolve(stdout ?? '');
      }
    );
  });
}

/** Windows only: where an installed app's program is, from the uninstall entries. */
export async function findInstalledProgram(name: RegExp): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  const outputs = await Promise.all(UNINSTALL_KEYS.map(queryUninstallKey));
  const entries = outputs.flatMap(parseUninstallEntries);
  return installedProgram(entries, name, (folder) => fs.readdirSync(folder));
}
