/**
 * Scenery entries that lead nowhere. X-Plane skips them without a word, so a pack that
 * moved, a drive that is not connected or a shortcut left behind by an uninstall only shows
 * as scenery that is missing in the sim.
 */
import * as fs from 'fs';
import * as path from 'path';
import { resolveLnkSync } from '@/lib/utils/resolveLnk';
import type { BrokenLink, ParsedIniEntry } from '../core/types';

/** Where a symlink points, or undefined when it cannot be read. */
function linkTarget(linkPath: string): string | undefined {
  try {
    return fs.readlinkSync(linkPath);
  } catch {
    return undefined;
  }
}

/** A symlink or junction whose target is gone. */
function isDeadLink(entryPath: string): boolean {
  try {
    if (!fs.lstatSync(entryPath).isSymbolicLink()) return false;
  } catch {
    return false;
  }
  return !fs.existsSync(entryPath);
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Every dead entry of one install: lines of scenery_packs.ini whose folder is missing, and
 * links and Windows shortcuts in Custom Scenery whose target is missing. One entry per name.
 */
export function findBrokenLinks(
  customSceneryPath: string,
  iniEntries: ParsedIniEntry[]
): BrokenLink[] {
  const found = new Map<string, BrokenLink>();

  for (const entry of iniEntries) {
    if (entry.isGlobalAirports || fs.existsSync(entry.fullPath)) continue;
    if (isDeadLink(entry.fullPath)) {
      found.set(entry.folderName, {
        kind: 'DEAD_LINK',
        name: entry.folderName,
        target: linkTarget(entry.fullPath),
      });
    } else {
      found.set(entry.folderName, {
        kind: 'MISSING_FOLDER',
        name: entry.folderName,
        ...(entry.sceneryPath ? { target: entry.sceneryPath, external: true } : {}),
      });
    }
  }

  let dirEntries: fs.Dirent[];
  try {
    dirEntries = fs.readdirSync(customSceneryPath, { withFileTypes: true });
  } catch {
    return [...found.values()];
  }

  for (const dirEntry of dirEntries) {
    if (found.has(dirEntry.name)) continue;
    const entryPath = path.join(customSceneryPath, dirEntry.name);
    if (dirEntry.isSymbolicLink() && !fs.existsSync(entryPath)) {
      found.set(dirEntry.name, {
        kind: 'DEAD_LINK',
        name: dirEntry.name,
        target: linkTarget(entryPath),
      });
      continue;
    }
    if (!dirEntry.isFile() || !dirEntry.name.toLowerCase().endsWith('.lnk')) continue;
    const resolved = resolveLnkSync(entryPath);
    // A shortcut that cannot be read at all is not ours to call dead: it may be to a file.
    if (!resolved.ok) continue;
    if (!isDirectory(resolved.targetPath)) {
      found.set(dirEntry.name, {
        kind: 'DEAD_SHORTCUT',
        name: dirEntry.name,
        target: resolved.targetPath,
      });
    }
  }

  return [...found.values()];
}
