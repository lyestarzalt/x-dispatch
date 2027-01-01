import * as fs from 'fs';
import * as path from 'path';
import { errorMessage } from '@/lib/utils/errors';
import { climbsOut } from '@/lib/utils/validation';
import { fileInUseError } from '../../core/fileErrors';
import type { BrowserError, Result } from '../../core/types';
import { err, isValidFolderName, ok } from '../../core/types';
import { validatePathWithin } from './pathGuard';

/**
 * Give an aircraft's folder another name, in the folder it already sits in. Returns the
 * aircraft's new path relative to `Aircraft`, which is how the rest of the app names it.
 */
export function renameAircraft(
  xplanePath: string,
  aircraftFolder: string,
  newName: string
): Result<string, BrowserError> {
  if (!aircraftFolder || climbsOut(aircraftFolder)) {
    return err({ code: 'PATH_TRAVERSAL', path: aircraftFolder });
  }
  if (!isValidFolderName(newName)) return err({ code: 'INVALID_NAME', name: newName });

  const aircraftRoot = path.join(xplanePath, 'Aircraft');
  const from = path.join(aircraftRoot, aircraftFolder);
  const to = path.join(path.dirname(from), newName);
  if (!validatePathWithin(aircraftRoot, from) || !validatePathWithin(aircraftRoot, to)) {
    return err({ code: 'PATH_TRAVERSAL', path: aircraftFolder });
  }
  if (!fs.existsSync(from)) return err({ code: 'NOT_FOUND', path: from });

  const renamed = path.relative(aircraftRoot, to);
  if (from === to) return ok(renamed);
  // A change of capitals only is the same folder where the system ignores case.
  const sameFolder = from.toLowerCase() === to.toLowerCase() && sameFile(from, to);
  if (!sameFolder && fs.existsSync(to)) return err({ code: 'NAME_TAKEN', name: newName });

  try {
    fs.renameSync(from, to);
    return ok(renamed);
  } catch (e) {
    return err(fileInUseError(e) ?? { code: 'RENAME_FAILED', path: from, reason: errorMessage(e) });
  }
}

/** Two spellings of one folder: the same inode on the same device. */
function sameFile(a: string, b: string): boolean {
  try {
    const first = fs.statSync(a);
    const second = fs.statSync(b);
    return first.ino === second.ino && first.dev === second.dev;
  } catch {
    return false;
  }
}
