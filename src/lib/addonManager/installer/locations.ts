/**
 * Install locations: folders on other drives where scenery can be installed. The pack
 * goes into the location and a link to it goes into Custom Scenery, so X-Plane reads
 * it as if it sat there. Main process only.
 *
 * Links the pilot made are respected: a pack already in Custom Scenery as a symlink,
 * a junction or a Windows shortcut is installed into the folder it points to, and no
 * link is made, replaced or removed for it here.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { freeBytes } from '@/lib/utils/fsEntries';
import logger from '@/lib/utils/logger';
import { resolveLnk, resolveLnkSync } from '@/lib/utils/resolveLnk';
import { isRecord } from '@/lib/utils/typeGuards';
import type { Result } from '../core/types';
import { err, ok } from '../core/types';

const LOCATIONS_FILE = 'addon_locations.json';
const LINK_TEST_PREFIX = '.xdispatch-linktest-';

export interface InstallLocation {
  id: string;
  /** Absolute folder; packs are installed directly inside it. */
  path: string;
}

/** A location as the Install tab shows it. */
export interface InstallLocationInfo extends InstallLocation {
  /** False while its drive is not connected. */
  available: boolean;
  /** Bytes free on its drive; null when unavailable or unknown. */
  freeBytes: number | null;
}

/** What the Install tab offers: the saved folders, and the room in Custom Scenery itself. */
export interface InstallLocationsState {
  locations: InstallLocationInfo[];
  /** Bytes free on the drive Custom Scenery is on; null when unknown. */
  customSceneryFreeBytes: number | null;
}

export type LocationError =
  | 'LOCATION_NOT_FOLDER'
  | 'LOCATION_INSIDE_XPLANE'
  | 'LOCATION_CONTAINS_XPLANE'
  | 'LOCATION_DUPLICATE'
  | 'LOCATION_NOT_WRITABLE'
  /** A link from Custom Scenery to this folder cannot be made (file system or network drive). */
  | 'LOCATION_LINK_UNSUPPORTED'
  | 'LOCATION_NOT_FOUND'
  | 'LOCATION_SAVE_FAILED';

/** Windows and macOS volumes ignore case by default; Linux does not. */
function fold(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'linux' ? resolved : resolved.toLowerCase();
}

export function samePath(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

/** True when `target` is `base` or sits anywhere inside it. */
export function isInsideOrSame(base: string, target: string): boolean {
  const foldedBase = fold(base);
  const foldedTarget = fold(target);
  if (foldedBase === foldedTarget) return true;
  const prefix = foldedBase.endsWith(path.sep) ? foldedBase : foldedBase + path.sep;
  return foldedTarget.startsWith(prefix);
}

/** The path with every link in it followed; the path itself when it cannot be read. */
async function realPathOrSelf(p: string): Promise<string> {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return path.resolve(p);
  }
}

function parseLocations(value: unknown): InstallLocation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is InstallLocation =>
      isRecord(item) &&
      typeof item.id === 'string' &&
      typeof item.path === 'string' &&
      path.isAbsolute(item.path)
  );
}

/** One JSON file in the app's data folder, with a list per X-Plane folder. */
export class LocationStore {
  private readonly filePath: string;

  constructor(
    appDataPath: string,
    private readonly xplanePath: string
  ) {
    this.filePath = path.join(appDataPath, LOCATIONS_FILE);
  }

  private readFile(): Record<string, unknown> {
    try {
      const data: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (isRecord(data) && isRecord(data.byXPlanePath)) return data.byXPlanePath;
    } catch {
      // No file yet, or one that cannot be read: start empty.
    }
    return {};
  }

  read(): InstallLocation[] {
    return parseLocations(this.readFile()[this.xplanePath]);
  }

  /** Written beside the file and renamed over it. Throws when the disk refuses. */
  update(change: (current: InstallLocation[]) => InstallLocation[]): InstallLocation[] {
    const all = this.readFile();
    const next = change(parseLocations(all[this.xplanePath]));
    const content = JSON.stringify(
      { version: 1, byXPlanePath: { ...all, [this.xplanePath]: next } },
      null,
      2
    );
    const temp = `${this.filePath}.tmp`;
    fs.writeFileSync(temp, content, 'utf-8');
    fs.renameSync(temp, this.filePath);
    return next;
  }
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function describeLocations(
  locations: InstallLocation[]
): Promise<InstallLocationInfo[]> {
  return Promise.all(
    locations.map(async (location) => {
      const available = await isDirectory(location.path);
      return {
        ...location,
        available,
        freeBytes: available ? await freeBytes(location.path) : null,
      };
    })
  );
}

/**
 * Make `linkPath` point at the folder `target`. On Windows a junction, which needs no
 * administrator rights; a directory symlink is tried when the junction is refused.
 */
export async function linkFolder(target: string, linkPath: string): Promise<void> {
  if (process.platform !== 'win32') {
    await fs.promises.symlink(target, linkPath, 'dir');
    return;
  }
  try {
    await fs.promises.symlink(target, linkPath, 'junction');
  } catch (junctionError) {
    try {
      await fs.promises.symlink(target, linkPath, 'dir');
    } catch {
      throw junctionError;
    }
  }
}

/**
 * Remove a link and nothing else. Never recursive: whatever the link points to stays.
 * A junction that `unlink` refuses goes with `rmdir`, which removes only the link.
 */
export async function removeLink(linkPath: string): Promise<void> {
  if (!(await fs.promises.lstat(linkPath)).isSymbolicLink()) {
    throw Object.assign(new Error(`Not a link: ${linkPath}`), { code: 'EINVAL' });
  }
  try {
    await fs.promises.unlink(linkPath);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EISDIR' && code !== 'EACCES') throw e;
    await fs.promises.rmdir(linkPath);
  }
}

/**
 * Whether a link in `linkDir` to a folder in `locationPath` works, tried with two
 * empty folders that are removed again. Catches a Custom Scenery drive that has no
 * links (exFAT) and a network target before a pack is extracted.
 */
export async function canLink(linkDir: string, locationPath: string): Promise<boolean> {
  const name = `${LINK_TEST_PREFIX}${crypto.randomUUID()}`;
  const target = path.join(locationPath, name);
  const link = path.join(linkDir, name);
  let linked = false;
  try {
    await fs.promises.mkdir(target);
    await linkFolder(target, link);
    linked = true;
    return samePath(await fs.promises.realpath(link), await fs.promises.realpath(target));
  } catch (e) {
    logger.addon.info(`No link possible from ${linkDir} to ${locationPath}`, e);
    return false;
  } finally {
    if (linked) await removeLink(link).catch(() => {});
    await fs.promises.rmdir(target).catch(() => {});
  }
}

/**
 * Check a folder the pilot picked. Returns the path to store, with links followed, so
 * a link into the X-Plane folder is seen for what it is.
 */
export async function validateLocation(
  xplanePath: string,
  dir: string,
  existing: InstallLocation[]
): Promise<Result<string, LocationError>> {
  if (!path.isAbsolute(dir) || !(await isDirectory(dir))) return err('LOCATION_NOT_FOLDER');
  const real = await realPathOrSelf(dir);
  const xplane = await realPathOrSelf(xplanePath);
  const customScenery = await realPathOrSelf(path.join(xplanePath, 'Custom Scenery'));

  if (isInsideOrSame(xplane, real) || isInsideOrSame(customScenery, real)) {
    return err('LOCATION_INSIDE_XPLANE');
  }
  if (isInsideOrSame(real, xplane) || isInsideOrSame(real, customScenery)) {
    return err('LOCATION_CONTAINS_XPLANE');
  }
  for (const location of existing) {
    if (samePath(await realPathOrSelf(location.path), real)) return err('LOCATION_DUPLICATE');
  }
  try {
    await fs.promises.access(real, fs.constants.W_OK);
  } catch {
    return err('LOCATION_NOT_WRITABLE');
  }
  if (!(await isDirectory(customScenery))) return err('LOCATION_LINK_UNSUPPORTED');
  // The same test also proves the folder takes a new folder, which `access` cannot on Windows.
  if (!(await canLink(customScenery, real))) return err('LOCATION_LINK_UNSUPPORTED');
  return ok(real);
}

/**
 * The folder a Windows shortcut `<targetPath>.lnk` points to, when there is no real
 * entry at `targetPath` and the shortcut leads to a folder. X-Plane and the scenery
 * list both read such a shortcut as the pack.
 */
export function sceneryShortcutTargetSync(targetPath: string): string | null {
  if (fs.existsSync(targetPath)) return null;
  const shortcut = `${targetPath}.lnk`;
  try {
    if (!fs.statSync(shortcut).isFile()) return null;
    const resolved = resolveLnkSync(shortcut);
    if (!resolved.ok) return null;
    return fs.statSync(resolved.targetPath).isDirectory() ? resolved.targetPath : null;
  } catch {
    return null;
  }
}

async function sceneryShortcutTarget(targetPath: string): Promise<string | null> {
  const shortcut = `${targetPath}.lnk`;
  try {
    if (!(await fs.promises.stat(shortcut)).isFile()) return null;
    const resolved = await resolveLnk(shortcut);
    if (!resolved.ok) return null;
    return (await isDirectory(resolved.targetPath)) ? resolved.targetPath : null;
  } catch {
    return null;
  }
}

/** Where an install really writes. */
export type Placement =
  /** The add-on's usual folder inside X-Plane. */
  | { kind: 'direct'; installPath: string }
  /** The usual folder is the pilot's own link or shortcut: write to what it points to. */
  | { kind: 'linked'; installPath: string }
  /** A new pack in an install location, then a link at `linkPath`. */
  | { kind: 'location'; installPath: string; linkPath: string };

export type PlacementError =
  /** `path` is a link whose folder is not reachable (drive not connected). */
  | { code: 'LINK_TARGET_MISSING'; path: string }
  | { code: 'LOCATION_UNAVAILABLE'; path: string }
  /** A folder of that name is already in the location and no link leads to it. */
  | { code: 'LOCATION_NAME_TAKEN'; path: string };

export interface PlacementRequest {
  /** The add-on's usual folder inside X-Plane. */
  targetPath: string;
  /** Scenery only: a `.lnk` shortcut beside the folder name counts as the pack. */
  shortcuts: boolean;
  /** The chosen location; null when the task named one that no longer exists. */
  location?: InstallLocation | null;
}

/**
 * Decide where a task writes, from what is on disk now. What is already there wins
 * over the chosen location: a pack is never split between two places.
 */
export async function resolvePlacement(
  request: PlacementRequest
): Promise<Result<Placement, PlacementError>> {
  const { targetPath, shortcuts, location } = request;
  const entry = await fs.promises.lstat(targetPath).catch(() => null);

  if (entry?.isSymbolicLink()) {
    if (!(await isDirectory(targetPath)))
      return err({ code: 'LINK_TARGET_MISSING', path: targetPath });
    return ok({ kind: 'linked', installPath: await fs.promises.realpath(targetPath) });
  }
  if (entry) return ok({ kind: 'direct', installPath: targetPath });

  if (shortcuts) {
    const shortcutTarget = await sceneryShortcutTarget(targetPath);
    if (shortcutTarget) return ok({ kind: 'linked', installPath: shortcutTarget });
  }

  if (location === undefined) return ok({ kind: 'direct', installPath: targetPath });
  if (location === null) return err({ code: 'LOCATION_UNAVAILABLE', path: '' });
  if (!(await isDirectory(location.path))) {
    return err({ code: 'LOCATION_UNAVAILABLE', path: location.path });
  }
  const installPath = path.join(location.path, path.basename(targetPath));
  if (await fs.promises.lstat(installPath).catch(() => null)) {
    return err({ code: 'LOCATION_NAME_TAKEN', path: installPath });
  }
  return ok({ kind: 'location', installPath, linkPath: targetPath });
}

/**
 * True when `realPath` is a pack folder directly inside one of the install locations:
 * the only linked folders a delete may remove along with the link.
 */
export function isInLocation(realPath: string, locationPaths: string[]): boolean {
  const parent = path.dirname(path.resolve(realPath));
  if (samePath(parent, realPath)) return false;
  return locationPaths.some((location) => samePath(location, parent));
}
