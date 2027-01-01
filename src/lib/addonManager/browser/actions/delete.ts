import * as fs from 'fs';
import * as path from 'path';
import { errorMessage } from '@/lib/utils/errors';
import { climbsOut } from '@/lib/utils/validation';
import { REMOVE_TREE, fileInUseError } from '../../core/fileErrors';
import type { BrowserError, Result } from '../../core/types';
import { err, ok } from '../../core/types';
import { describeScript, scriptsDir } from '../scanners/luaScriptScanner';
import { validatePathWithin } from './pathGuard';

/**
 * Delete an aircraft folder.
 */
export function deleteAircraft(
  xplanePath: string,
  aircraftFolder: string
): Result<void, BrowserError> {
  if (climbsOut(aircraftFolder)) {
    return err({ code: 'PATH_TRAVERSAL', path: aircraftFolder });
  }

  const aircraftRoot = path.join(xplanePath, 'Aircraft');
  const folder = path.join(aircraftRoot, aircraftFolder);

  if (!validatePathWithin(aircraftRoot, folder)) {
    return err({ code: 'PATH_TRAVERSAL', path: aircraftFolder });
  }

  if (!fs.existsSync(folder)) {
    return err({ code: 'NOT_FOUND', path: folder });
  }

  try {
    fs.rmSync(folder, REMOVE_TREE);
    return ok(undefined);
  } catch (e) {
    return err(
      fileInUseError(e) ?? { code: 'DELETE_FAILED', path: folder, reason: errorMessage(e) }
    );
  }
}

/**
 * Delete a plugin folder.
 */
export function deletePlugin(xplanePath: string, pluginFolder: string): Result<void, BrowserError> {
  if (climbsOut(pluginFolder) || pluginFolder.includes('/')) {
    return err({ code: 'PATH_TRAVERSAL', path: pluginFolder });
  }

  const pluginsRoot = path.join(xplanePath, 'Resources', 'plugins');
  const folder = path.join(pluginsRoot, pluginFolder);

  if (!validatePathWithin(pluginsRoot, folder)) {
    return err({ code: 'PATH_TRAVERSAL', path: pluginFolder });
  }

  if (!fs.existsSync(folder)) {
    return err({ code: 'NOT_FOUND', path: folder });
  }

  try {
    fs.rmSync(folder, REMOVE_TREE);
    return ok(undefined);
  } catch (e) {
    return err(
      fileInUseError(e) ?? { code: 'DELETE_FAILED', path: folder, reason: errorMessage(e) }
    );
  }
}

/**
 * Delete a livery folder.
 */
export function deleteLivery(
  xplanePath: string,
  aircraftFolder: string,
  liveryFolder: string
): Result<void, BrowserError> {
  if (climbsOut(aircraftFolder) || climbsOut(liveryFolder)) {
    return err({ code: 'PATH_TRAVERSAL', path: `${aircraftFolder}/${liveryFolder}` });
  }

  const liveriesRoot = path.join(xplanePath, 'Aircraft', aircraftFolder, 'liveries');
  const folder = path.join(liveriesRoot, liveryFolder);

  if (!validatePathWithin(liveriesRoot, folder)) {
    return err({ code: 'PATH_TRAVERSAL', path: liveryFolder });
  }

  if (!fs.existsSync(folder)) {
    return err({ code: 'NOT_FOUND', path: folder });
  }

  try {
    fs.rmSync(folder, REMOVE_TREE);
    return ok(undefined);
  } catch (e) {
    return err(
      fileInUseError(e) ?? { code: 'DELETE_FAILED', path: folder, reason: errorMessage(e) }
    );
  }
}

/**
 * Delete a script. One in a folder of its own goes with that folder: the folder is the
 * add-on, and a file taken out of it leaves the rest behind for an updater to restore.
 */
export function deleteLuaScript(
  xplanePath: string,
  scriptPath: string
): Result<void, BrowserError> {
  if (!scriptPath || scriptPath.includes('\\') || climbsOut(scriptPath)) {
    return err({ code: 'PATH_TRAVERSAL', path: scriptPath });
  }

  const script = describeScript(xplanePath, scriptPath);
  if (!script) {
    return err(
      scriptPath.includes('/')
        ? { code: 'PATH_TRAVERSAL', path: scriptPath }
        : { code: 'INVALID_INPUT', field: 'fileName' }
    );
  }

  const root = scriptsDir(xplanePath, script.kind);
  const filePath = path.join(script.dir, path.posix.basename(scriptPath));
  if (!validatePathWithin(root, filePath)) {
    return err({ code: 'PATH_TRAVERSAL', path: scriptPath });
  }

  if (!fs.existsSync(filePath)) {
    return err({ code: 'NOT_FOUND', path: filePath });
  }

  const target = script.folder === null ? filePath : script.dir;
  try {
    if (script.folder === null) fs.unlinkSync(target);
    else fs.rmSync(target, REMOVE_TREE);
    return ok(undefined);
  } catch (e) {
    return err(
      fileInUseError(e) ?? { code: 'DELETE_FAILED', path: target, reason: errorMessage(e) }
    );
  }
}
