import * as fs from 'fs';
import * as path from 'path';
import { errorMessage } from '@/lib/utils/errors';
import { fileInUseError } from '../core/fileErrors';
import {
  type ParsedIniEntry,
  type Result,
  type SceneryEntry,
  type SceneryError,
  err,
  ok,
} from '../core/types';

const SCENERY_PACK_PREFIX = 'SCENERY_PACK ';
const SCENERY_PACK_DISABLED_PREFIX = 'SCENERY_PACK_DISABLED ';
export const GLOBAL_AIRPORTS_MARKER = '*GLOBAL_AIRPORTS*';

/**
 * Parse scenery_packs.ini file into entries.
 * Skips comments, empty lines, and the I/A header lines.
 */
export function parseSceneryPacksIni(
  iniPath: string,
  customSceneryPath: string
): Result<ParsedIniEntry[], SceneryError> {
  if (!fs.existsSync(iniPath)) {
    return err({ code: 'INI_NOT_FOUND', path: iniPath });
  }

  let content: string;
  try {
    content = fs.readFileSync(iniPath, 'utf-8');
  } catch (e) {
    const message = errorMessage(e);
    return err({ code: 'INI_PARSE_ERROR', line: 0, content: message });
  }

  const lines = content.split('\n');
  const entries: ParsedIniEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (rawLine === undefined) continue;
    const line = rawLine.trim();

    // Skip empty lines and header
    if (line === '' || line === 'I' || line === 'A' || line.startsWith('1000')) {
      continue;
    }

    let enabled: boolean;
    let sceneryPath: string;

    if (line.startsWith(SCENERY_PACK_DISABLED_PREFIX)) {
      enabled = false;
      sceneryPath = line.slice(SCENERY_PACK_DISABLED_PREFIX.length).trim();
    } else if (line.startsWith(SCENERY_PACK_PREFIX)) {
      enabled = true;
      sceneryPath = line.slice(SCENERY_PACK_PREFIX.length).trim();
    } else {
      // Unknown line format, skip
      continue;
    }

    // Remove trailing slash if present
    if (sceneryPath.endsWith('/')) {
      sceneryPath = sceneryPath.slice(0, -1);
    }

    // Check for *GLOBAL_AIRPORTS*
    if (sceneryPath === GLOBAL_AIRPORTS_MARKER) {
      entries.push({
        folderName: GLOBAL_AIRPORTS_MARKER,
        fullPath: '',
        enabled,
        isGlobalAirports: true,
        originalLine: line,
      });
      continue;
    }

    // Extract folder name from path (last component)
    const folderName = path.basename(sceneryPath);

    const xplaneRoot = path.dirname(customSceneryPath);

    // Absolute paths (e.g. /Volumes/ExternalDrive/scenery/) are used as-is
    // Relative paths (e.g. Custom Scenery/FolderName/) are resolved from X-Plane root
    const isAbsolute = path.isAbsolute(sceneryPath);
    const fullPath = isAbsolute ? sceneryPath : path.join(xplaneRoot, sceneryPath);
    const resolvedFull = path.resolve(fullPath);

    if (!isAbsolute) {
      // Defense-in-depth: validate resolved relative path is within X-Plane directory
      // Skip entries with path traversal attempts
      const resolvedRoot = path.resolve(xplaneRoot);
      if (!resolvedFull.startsWith(resolvedRoot + path.sep)) {
        continue; // Skip this entry - potential path traversal
      }
    }

    entries.push({
      folderName,
      fullPath: resolvedFull,
      enabled,
      isGlobalAirports: false,
      originalLine: line,
      sceneryPath: isAbsolute ? sceneryPath : undefined,
    });
  }

  return ok(entries);
}

/**
 * Write sorted scenery entries back to scenery_packs.ini.
 * Inserts *GLOBAL_AIRPORTS* before first DefaultAirport entry.
 */
export function writeSceneryPacksIni(
  iniPath: string,
  entries: SceneryEntry[]
): Result<void, SceneryError> {
  const lines: string[] = [];

  // Header, exactly as X-Plane writes it. X-Plane 12.4 treats a file without
  // the SCENERY line as unreadable and rebuilds it from the folder scan, which
  // turns every pack back on.
  lines.push('I');
  lines.push('1000 Version');
  lines.push('SCENERY');
  lines.push('');

  for (const entry of entries) {
    const prefix = entry.enabled ? SCENERY_PACK_PREFIX : SCENERY_PACK_DISABLED_PREFIX;
    if (entry.isGlobalAirports) {
      lines.push(`${prefix}${GLOBAL_AIRPORTS_MARKER}`);
    } else if (entry.sceneryPath) {
      // Absolute/external path — preserve as-is
      const trailingSlash = entry.sceneryPath.endsWith('/') ? '' : '/';
      lines.push(`${prefix}${entry.sceneryPath}${trailingSlash}`);
    } else {
      lines.push(`${prefix}Custom Scenery/${entry.folderName}/`);
    }
  }

  try {
    fs.writeFileSync(iniPath, lines.join('\n') + '\n', 'utf-8');
    return ok(undefined);
  } catch (e) {
    return err(
      fileInUseError(e) ?? { code: 'WRITE_FAILED', path: iniPath, reason: errorMessage(e) }
    );
  }
}

const MAX_BACKUPS = 10;

/**
 * Create a backup of scenery_packs.ini.
 * Returns the backup file path.
 * Automatically cleans up old backups, keeping only the last MAX_BACKUPS.
 */
export function backupSceneryPacksIni(
  iniPath: string,
  backupDir: string
): Result<string, SceneryError> {
  if (!fs.existsSync(iniPath)) {
    return err({ code: 'INI_NOT_FOUND', path: iniPath });
  }

  try {
    // Create backup directory if needed
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    // Generate backup filename with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `scenery_packs_${timestamp}.ini`);

    fs.copyFileSync(iniPath, backupPath);

    // Cleanup old backups - keep only last MAX_BACKUPS
    cleanupOldBackups(backupDir);

    return ok(backupPath);
  } catch (e) {
    const message = errorMessage(e);
    return err({ code: 'BACKUP_FAILED', reason: message });
  }
}

/**
 * Remove old backups, keeping only the most recent MAX_BACKUPS files.
 */
function cleanupOldBackups(backupDir: string): void {
  try {
    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('scenery_packs_') && f.endsWith('.ini'))
      .map((f) => ({
        name: f,
        path: path.join(backupDir, f),
        mtime: fs.statSync(path.join(backupDir, f)).mtime.getTime(),
      }))
      .sort((a, b) => b.mtime - a.mtime); // Newest first

    // Delete all but the newest MAX_BACKUPS
    for (let i = MAX_BACKUPS; i < files.length; i++) {
      const file = files[i];
      if (file) fs.unlinkSync(file.path);
    }
  } catch {
    // Ignore cleanup errors - not critical
  }
}
