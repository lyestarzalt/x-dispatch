/**
 * What every extractor takes and returns, and the path rules they all apply:
 * junk files are skipped, the add-on's folder inside the archive is stripped,
 * and nothing may escape the target folder.
 */
import type { VerificationStats } from '../types';
import { isIgnoredName } from '../types';

export interface ExtractOptions {
  /** The archive file, or a folder when the source is a dropped directory. */
  archivePath: string;
  /** Target directory */
  targetDir: string;
  /** Internal root to strip from paths (e.g., "MyAddon/") */
  internalRoot?: string;
  /** Password for encrypted archives */
  password?: string;
  /** Every volume of a split archive, in order; `archivePath` is the first. */
  volumes?: string[];
  /** Extract only these entries (archive paths, as listed). */
  only?: string[];
  /** Progress callback: (bytesWritten, currentFile) */
  onProgress?: (bytes: number, file: string) => void;
}

export interface ExtractResult {
  stats: VerificationStats;
  extractedFiles: string[];
}

export function emptyStats(): VerificationStats {
  return { totalFiles: 0, verifiedFiles: 0, failedFiles: 0, skippedFiles: 0 };
}

/** Archive paths use `/`; engines on Windows may report `\`. */
export function normalizeEntryPath(entryPath: string): string {
  return entryPath.replace(/\\/g, '/');
}

/**
 * Check if a path component should be ignored
 */
export function shouldIgnore(filePath: string): boolean {
  const parts = normalizeEntryPath(filePath).split('/');
  return parts.some(isIgnoredName);
}

/**
 * A name Windows keeps for a device (CON, PRN, AUX, NUL, COM1–9, LPT1–9), with
 * or without an extension. No file of that name can be created there.
 */
export function isWindowsReservedName(name: string): boolean {
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name);
}

/**
 * Sanitize path to prevent directory traversal attacks
 */
export function sanitizePath(entryPath: string): string | null {
  const normalized = normalizeEntryPath(entryPath);

  // Reject absolute paths
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return null;

  // Reject path traversal
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) return null;

  return parts.filter((p) => p !== '').join('/');
}

/**
 * Where an archive entry lands relative to the target, or null to skip it:
 * junk, outside the add-on's folder, not in `only`, or an unsafe path.
 */
export function resolveEntryTarget(
  entryPath: string,
  options: Pick<ExtractOptions, 'internalRoot' | 'only'>
): string | null {
  const normalized = normalizeEntryPath(entryPath);
  if (shouldIgnore(normalized)) return null;
  if (options.only && !options.only.some((o) => normalizeEntryPath(o) === normalized)) return null;

  let relative = normalized;
  if (options.internalRoot) {
    if (!normalized.startsWith(options.internalRoot)) return null;
    relative = normalized.substring(options.internalRoot.length);
  }
  if (!relative) return null;
  // Windows cannot create the file, and the add-on cannot have used it there.
  if (process.platform === 'win32' && relative.split('/').some(isWindowsReservedName)) return null;

  // Unsafe paths are refused as written, before any character is replaced.
  const safe = sanitizePath(relative);
  return safe !== null && process.platform === 'win32' ? windowsSafePath(safe) : safe;
}

/** Characters Windows refuses in a file or folder name: `< > : " | ? *` and control characters. */
// eslint-disable-next-line no-control-regex
const WINDOWS_REFUSED = /[<>:"|?*\u0000-\u001f]/g;

/**
 * The path with every character Windows refuses replaced by `_`, so an archive made on
 * a Mac (a livery folder "03-Qantas < 2016") still installs. X-Plane finds liveries and
 * scenery by folder, and no file inside can refer to a name Windows cannot hold.
 */
function windowsSafePath(relative: string): string {
  return relative
    .split('/')
    .map((segment) => segment.replace(WINDOWS_REFUSED, '_'))
    .join('/');
}
