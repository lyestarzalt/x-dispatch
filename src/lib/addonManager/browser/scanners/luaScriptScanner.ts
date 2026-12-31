import * as fs from 'fs';
import * as path from 'path';
import { isDirEntrySync, isFileEntrySync } from '@/lib/utils/fsEntries';
import type { LuaScriptInfo, ScriptKind } from '../../core/types';
import { parseSkunkCraftsText } from '../version/detector';

/**
 * Where each kind of script lives and how one is switched off. FlyWithLua runs every
 * `.lua` in its Scripts folder; XPPython3 loads every `PI_*.py` in PythonPlugins. A script
 * is switched off by giving it an extension neither plugin reads.
 *
 * Both also load a script kept in a folder of its own, one level down, so an updater can
 * look after it (FlyWithLua 2.8.20, XPPython3 4.8):
 * - `Scripts/<Name>/<Name>.lua`, or every `.lua` in the folder when it holds a
 *   `skunkcrafts_updater.cfg`. `EnableScriptSubfolders = 0` in `fwl_prefs.ini` turns it off.
 * - `PythonPlugins/PI_<name>/PI_*.py`; the folder name holds no dot and no dash.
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

const UPDATER_CFG = 'skunkcrafts_updater.cfg';

/** The folder a kind of script lives in. */
export function scriptsDir(xplanePath: string, kind: ScriptKind): string {
  const folder = SCRIPT_FOLDERS.find((candidate) => candidate.kind === kind)!;
  return path.join(xplanePath, 'Resources', 'plugins', ...folder.dir);
}

/** A script's own folder and file name out of `Folder/file.lua`; null for a deeper path. */
function splitScriptPath(scriptPath: string): { folder: string | null; file: string } | null {
  const parts = scriptPath.split('/');
  if (parts.length === 1) return { folder: null, file: parts[0]! };
  if (parts.length === 2 && parts[0] && parts[1]) return { folder: parts[0], file: parts[1] };
  return null;
}

/** True for a folder name XPPython3 looks into for a plugin. */
function isPythonPluginFolder(name: string): boolean {
  return name.startsWith('PI_') && !name.includes('.') && !name.includes('-');
}

/**
 * What a script is, from its path under the scripts folder (`zoom.lua`, `Pkg/Pkg.lua`):
 * its kind, whether it is on, the folder the file sits in, its own folder when it has one
 * and the file name it takes when switched. Null for a file that is not a script.
 */
export function describeScript(
  xplanePath: string,
  scriptPath: string
): {
  kind: ScriptKind;
  enabled: boolean;
  dir: string;
  folder: string | null;
  toggledName: string;
} | null {
  const parts = splitScriptPath(scriptPath);
  if (!parts) return null;
  const { folder: own, file } = parts;
  const ext = path.extname(file).toLowerCase();
  for (const folder of SCRIPT_FOLDERS) {
    if (ext !== folder.on && ext !== folder.off) continue;
    if (!file.startsWith(folder.prefix)) continue;
    if (own !== null && folder.kind === 'python' && !isPythonPluginFolder(own)) continue;
    const enabled = ext === folder.on;
    const stem = file.slice(0, file.length - ext.length);
    const root = scriptsDir(xplanePath, folder.kind);
    return {
      kind: folder.kind,
      enabled,
      dir: own === null ? root : path.join(root, own),
      folder: own,
      toggledName: stem + (enabled ? folder.off : folder.on),
    };
  }
  return null;
}

/** The name a profile keeps a script under: its own folder first when it has one. */
export function scriptProfileKey(script: Pick<LuaScriptInfo, 'displayName' | 'folder'>): string {
  return script.folder ? `${script.folder}/${script.displayName}` : script.displayName;
}

/** False when the pilot turned FlyWithLua's subfolder search off in `fwl_prefs.ini`. */
function luaSubfoldersEnabled(xplanePath: string): boolean {
  const prefs = path.join(xplanePath, 'Resources', 'plugins', 'FlyWithLua', 'fwl_prefs.ini');
  try {
    return !/^\s*EnableScriptSubfolders\s*=\s*0\b/m.test(fs.readFileSync(prefs, 'utf-8'));
  } catch {
    return true;
  }
}

function readDir(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function versionOf(dir: string): string | undefined {
  try {
    return parseSkunkCraftsText(fs.readFileSync(path.join(dir, UPDATER_CFG), 'utf-8'))?.version;
  } catch {
    return undefined;
  }
}

/** How much of a script is read to find what it says about itself. */
const DESCRIPTION_READ_BYTES = 4096;
const DESCRIPTION_MAX_LENGTH = 140;

/**
 * What a script says it is, from the top of its file. A Lua script: the first comment line
 * with words in it before any code, the name after `Script:` when the author used that
 * header. A Python plugin: the `Desc` it hands X-Plane, else the first line of its
 * docstring. Undefined when the file opens with code.
 */
export function scriptDescription(kind: ScriptKind, text: string): string | undefined {
  const clean = (value: string) => {
    const tidy = value.replace(/\s+/g, ' ').trim();
    return /\p{L}{3}/u.test(tidy) ? tidy.slice(0, DESCRIPTION_MAX_LENGTH) : undefined;
  };

  if (kind === 'python') {
    const desc = text.match(/\bDesc\s*=\s*(["'])(.+?)\1/);
    if (desc) return clean(desc[2]!);
    const doc = text.match(/^\s*(?:#[^\n]*\n\s*)*(?:"""|''')\s*([^\n]*)/);
    return doc ? clean(doc[1]!.replace(/(?:"""|''')\s*$/, '')) : undefined;
  }

  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#!')) continue;
    if (!inBlock && !line.startsWith('--')) return undefined;
    if (!inBlock && /^--\[=*\[/.test(line)) inBlock = true;
    const closes = inBlock && /\]=*\]/.test(line);
    // Comment marks and the rules authors draw with them, at both ends of the line.
    const words = line
      .replace(/^--\[=*\[/, '')
      .replace(/\]=*\].*$/, '')
      .replace(/^[-\s*=#]+/, '')
      .replace(/[-\s*=#]+$/, '');
    const named = words.match(/^Script\s*:\s*(.+)$/i);
    const found = clean(named ? named[1]! : words);
    if (found) return found;
    if (closes) inBlock = false;
  }
  return undefined;
}

function readDescription(kind: ScriptKind, filePath: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(DESCRIPTION_READ_BYTES);
    const read = fs.readSync(fd, buffer, 0, DESCRIPTION_READ_BYTES, 0);
    return scriptDescription(kind, buffer.toString('utf8', 0, read));
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Scan FlyWithLua/Scripts for Lua scripts and PythonPlugins for XPPython3 plugins, those
 * kept in a folder of their own included.
 */
export function scanLuaScripts(xplanePath: string): LuaScriptInfo[] {
  const results: LuaScriptInfo[] = [];

  for (const folder of SCRIPT_FOLDERS) {
    const root = scriptsDir(xplanePath, folder.kind);
    const entries = readDir(root);

    const add = (own: string | null, fileName: string, version?: string): boolean => {
      const scriptPath = own === null ? fileName : `${own}/${fileName}`;
      const script = describeScript(xplanePath, scriptPath);
      if (!script || script.kind !== folder.kind) return false;
      const description = readDescription(script.kind, path.join(script.dir, fileName));
      results.push({
        fileName: scriptPath,
        displayName: path.basename(fileName, path.extname(fileName)),
        enabled: script.enabled,
        kind: script.kind,
        ...(own !== null && { folder: own }),
        ...(version && { version }),
        ...(description && { description }),
      });
      return true;
    };

    /** Top-level scripts that run, in lower case: FlyWithLua lets one hide a folder's script. */
    const running = new Set<string>();
    for (const entry of entries) {
      if (!isFileEntrySync(entry, root)) continue;
      if (add(null, entry.name) && path.extname(entry.name).toLowerCase() === folder.on) {
        running.add(entry.name.toLowerCase());
      }
    }

    if (folder.kind === 'lua' && !luaSubfoldersEnabled(xplanePath)) continue;

    for (const entry of entries) {
      if (!isDirEntrySync(entry, root)) continue;
      if (folder.kind === 'python' && !isPythonPluginFolder(entry.name)) continue;
      const dir = path.join(root, entry.name);
      const files = readDir(dir).filter((file) => isFileEntrySync(file, dir));
      const managed = files.some((file) => file.name.toLowerCase() === UPDATER_CFG);
      const version = managed ? versionOf(dir) : undefined;
      for (const file of files) {
        if (folder.kind === 'lua' && !managed) {
          // Without an updater file FlyWithLua loads only the script named like its folder,
          // and not even that one when a script of that name runs from Scripts itself.
          const stem = path.basename(file.name, path.extname(file.name));
          if (stem.toLowerCase() !== entry.name.toLowerCase()) continue;
          if (running.has(`${stem}${folder.on}`.toLowerCase())) continue;
        }
        add(entry.name, file.name, version);
      }
    }
  }

  // Top-level scripts first, then each folder's, both by name.
  const byName = (a: string, b: string) => a.toLowerCase().localeCompare(b.toLowerCase());
  return results.sort(
    (a, b) => byName(a.folder ?? '', b.folder ?? '') || byName(a.displayName, b.displayName)
  );
}
