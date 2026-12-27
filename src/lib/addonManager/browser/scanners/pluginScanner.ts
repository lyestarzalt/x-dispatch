import * as fs from 'fs';
import * as path from 'path';
import { isDirEntry, isFileEntry } from '@/lib/utils/fsEntries';
import type { PluginInfo, PluginPlatform } from '../../core/types';
import { detectVersion, findUpdaterCfg, findVersionFiles } from '../version/detector';

const MAX_XPL_SEARCH_DEPTH = 3;

/**
 * Scan Resources/plugins/ for installed plugins.
 * Async so a rescan never blocks the main process.
 */
export async function scanPlugins(
  xplanePath: string,
  system: NodeJS.Platform = process.platform
): Promise<PluginInfo[]> {
  const pluginsDir = path.join(xplanePath, 'Resources', 'plugins');
  if (!fs.existsSync(pluginsDir)) return [];

  const results: PluginInfo[] = [];

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(pluginsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (!(await isDirEntry(entry, pluginsDir)) || entry.name.startsWith('.')) continue;

    const pluginPath = path.join(pluginsDir, entry.name);
    const info = await scanSinglePluginFolder(pluginPath, entry.name, system);
    if (info) results.push(info);
  }

  // Sort alphabetically
  return results.sort((a, b) =>
    a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase())
  );
}

/**
 * Scan a single plugin folder.
 */
async function scanSinglePluginFolder(
  pluginPath: string,
  folderName: string,
  system: NodeJS.Platform
): Promise<PluginInfo | undefined> {
  const { xplFiles, xfmpFiles } = await findXplFiles(pluginPath, MAX_XPL_SEARCH_DEPTH);

  if (xplFiles.length === 0 && xfmpFiles.length === 0) return undefined;

  const enabled = xplFiles.length > 0;
  const allFiles = enabled ? xplFiles : xfmpFiles;
  const platforms = pluginPlatforms(allFiles);
  const platform = platformLabel(platforms);

  // Version detection
  const updaterCfg = await findUpdaterCfg(pluginPath);
  const versionFiles = await findVersionFiles(pluginPath);
  const versionData = await detectVersion(updaterCfg, versionFiles);

  // FlyWithLua special case
  let hasScripts = false;
  let scriptCount = 0;
  if (folderName.toLowerCase() === 'flywithlua') {
    const scriptsDir = path.join(pluginPath, 'Scripts');
    try {
      const scriptEntries = await fs.promises.readdir(scriptsDir, { withFileTypes: true });
      let count = 0;
      for (const e of scriptEntries) {
        if (
          (await isFileEntry(e, scriptsDir)) &&
          ['.lua', '.xfml'].includes(path.extname(e.name).toLowerCase())
        ) {
          count++;
        }
      }
      hasScripts = count > 0;
      scriptCount = count;
    } catch {
      // Ignore (or no Scripts folder)
    }
  }

  return {
    folderName,
    displayName: folderName,
    xplFiles: allFiles,
    enabled,
    platform,
    platforms,
    missingForSystem: isMissingForSystem(platforms, system),
    version: versionData?.version,
    updateUrl: versionData?.updateUrl,
    latestVersion: undefined,
    hasUpdate: false,
    locked: false,
    hasScripts,
    scriptCount,
    cfgDisabled: versionData?.cfgDisabled,
  };
}

/**
 * Find .xpl and .xfmp files recursively up to maxDepth.
 */
async function findXplFiles(
  dir: string,
  maxDepth: number
): Promise<{ xplFiles: string[]; xfmpFiles: string[] }> {
  const xplFiles: string[] = [];
  const xfmpFiles: string[] = [];

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relativePath = path.relative(dir, fullPath);

      if (await isFileEntry(entry, currentDir)) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.xpl') xplFiles.push(relativePath);
        if (ext === '.xfmp') xfmpFiles.push(relativePath);
      }
      if (await isDirEntry(entry, currentDir)) {
        await walk(fullPath, depth + 1);
      }
    }
  }

  await walk(dir, 0);
  return { xplFiles, xfmpFiles };
}

const PLATFORM_OF: Record<string, PluginPlatform> = {
  win: 'win',
  win_x64: 'win',
  mac: 'mac',
  mac_x64: 'mac',
  lin: 'lin',
  lin_x64: 'lin',
};

/**
 * The systems a plugin ships a binary for, read off X-Plane's two layouts: a folder per
 * system (`win_x64/Name.xpl`) or a file per system (`64/mac.xpl`, `lin.xpl`). Empty when
 * neither layout is used, which says nothing about what the plugin runs on.
 */
export function pluginPlatforms(xplFiles: string[]): PluginPlatform[] {
  const found = new Set<PluginPlatform>();
  for (const file of xplFiles) {
    const parts = file.toLowerCase().split(/[/\\]/);
    const fileName = parts.pop() ?? '';
    const stem = fileName.replace(/\.(xpl|xfmp)$/, '');
    const fromFile = PLATFORM_OF[stem];
    if (fromFile) found.add(fromFile);
    for (const part of parts) {
      const fromFolder = PLATFORM_OF[part];
      if (fromFolder) found.add(fromFolder);
    }
  }
  return (['win', 'mac', 'lin'] as const).filter((platform) => found.has(platform));
}

/** The badge a plugin row shows for its systems. */
function platformLabel(platforms: PluginPlatform[]): PluginInfo['platform'] {
  if (platforms.length >= 2) return 'multi';
  return platforms[0] ?? 'unknown';
}

const SYSTEM_PLATFORM: Partial<Record<NodeJS.Platform, PluginPlatform>> = {
  win32: 'win',
  darwin: 'mac',
  linux: 'lin',
};

/** The plugin names its systems and the one X-Plane runs on here is not among them. */
export function isMissingForSystem(platforms: PluginPlatform[], system: NodeJS.Platform): boolean {
  const own = SYSTEM_PLATFORM[system];
  return own !== undefined && platforms.length > 0 && !platforms.includes(own);
}
