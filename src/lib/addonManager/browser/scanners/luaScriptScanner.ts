import * as fs from 'fs';
import * as path from 'path';
import { isFileEntrySync } from '@/lib/utils/fsEntries';
import type { LuaScriptInfo, ScriptKind } from '../../core/types';

/**
 * Where each kind of script lives and how one is switched off. FlyWithLua runs every
 * `.lua` in its Scripts folder; XPPython3 loads every `PI_*.py` in PythonPlugins. A script
 * is switched off by giving it an extension neither plugin reads.
 */
interface ScriptFolder {
  kind: ScriptKind;
  /** Folder under `Resources/plugins`. */
  dir: string[];
  on: string;
  off: string;
  /** XPPython3 only loads files whose name starts with this. */
  prefix: string;
}

const SCRIPT_FOLDERS: ScriptFolder[] = [
  { kind: 'lua', dir: ['FlyWithLua', 'Scripts'], on: '.lua', off: '.xfml', prefix: '' },
  { kind: 'python', dir: ['PythonPlugins'], on: '.py', off: '.xfmy', prefix: 'PI_' },
];

/** The folder a kind of script lives in. */
export function scriptsDir(xplanePath: string, kind: ScriptKind): string {
  const folder = SCRIPT_FOLDERS.find((candidate) => candidate.kind === kind)!;
  return path.join(xplanePath, 'Resources', 'plugins', ...folder.dir);
}

/**
 * What a script file is, from its name alone: its kind, whether it is on, its folder and
 * the name it takes when switched. Null for a file that is not a script.
 */
export function describeScript(
  xplanePath: string,
  fileName: string
): { kind: ScriptKind; enabled: boolean; dir: string; toggledName: string } | null {
  const ext = path.extname(fileName).toLowerCase();
  for (const folder of SCRIPT_FOLDERS) {
    if (ext !== folder.on && ext !== folder.off) continue;
    if (!fileName.startsWith(folder.prefix)) continue;
    const enabled = ext === folder.on;
    const stem = fileName.slice(0, fileName.length - ext.length);
    return {
      kind: folder.kind,
      enabled,
      dir: scriptsDir(xplanePath, folder.kind),
      toggledName: stem + (enabled ? folder.off : folder.on),
    };
  }
  return null;
}

/**
 * Scan FlyWithLua/Scripts for Lua scripts and PythonPlugins for XPPython3 plugins.
 */
export function scanLuaScripts(xplanePath: string): LuaScriptInfo[] {
  const results: LuaScriptInfo[] = [];

  for (const folder of SCRIPT_FOLDERS) {
    const dir = scriptsDir(xplanePath, folder.kind);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!isFileEntrySync(entry, dir)) continue;
      const script = describeScript(xplanePath, entry.name);
      if (!script || script.kind !== folder.kind) continue;
      results.push({
        fileName: entry.name,
        displayName: path.basename(entry.name, path.extname(entry.name)),
        enabled: script.enabled,
        kind: script.kind,
      });
    }
  }

  // Sort alphabetically
  return results.sort((a, b) =>
    a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase())
  );
}
