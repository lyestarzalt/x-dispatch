import type { FileInUseError } from './fileErrors';

/**
 * Result type for operations that can fail.
 * Use instead of throwing exceptions for expected failures.
 */
export type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

/**
 * Scenery classification priority tiers.
 * Lower number = higher in scenery_packs.ini file.
 */
export enum SceneryPriority {
  FixedHighPriority = 0, // SAM library
  Airport = 1, // Custom airports
  DefaultAirport = 2, // Laminar gateway airports
  Library = 3, // Scenery libraries
  Other = 4, // Plugins, misc
  Overlay = 5, // DSF overlays
  AirportMesh = 6, // Airport-specific mesh
  Mesh = 7, // Terrain mesh
  Unrecognized = 8, // Unknown type
}

/**
 * DSF header parsing result - discriminated union, no null.
 */
export type DsfInfo =
  | { parsed: false }
  | {
      parsed: true;
      isOverlay: boolean;
      creationAgent: string;
      hasTerrainRefs: boolean;
      /** The header sets exclusion zones (`sim/exclude_obj` and the like). */
      hasExclusions?: boolean;
    };

/**
 * Result of scanning a scenery folder for classification markers.
 */
export interface SceneryClassification {
  hasLibraryTxt: boolean;
  hasEarthNavData: boolean;
  hasAptDat: boolean;
  hasPlugins: boolean;
  hasDsf: boolean;
  dsfInfo: DsfInfo;
  dsfCount: number;
  dsfFilenames: string[];
  /** Full paths of the first few tiles, enough to learn which libraries the pack needs. */
  dsfPaths: string[];
  libraryExports: string[];
  /** Airports the pack's apt.dat declares, upper case, for spotting packs that overlap. */
  airportIcaos?: string[];
  /** Other names those airports go by (header ID, FAA code, local code), none of them in `airportIcaos`. */
  airportAliases?: string[];
  /** Countries of those airports as apt.dat names them (`FRA France`), most common first. */
  airportCountries?: string[];
  /** A subfolder that is a scenery pack itself: the archive was unpacked one level too deep. */
  nestedPack?: string;
  /** The folder holds no files at all. */
  empty?: boolean;
  /** A `sam.xml` at the pack's root: it animates jetways through the SAM plugin. */
  hasSamXml?: boolean;
  /** A Living Scenery Technology file at the pack's root: that plugin moves its objects. */
  hasLivingScenery?: boolean;
  /** Plugins the pack ships in its own `plugins` folder, by folder name (AutoGate, GroundTraffic). */
  pluginNames?: string[];
  /** Every tile only hides what lies under it: exclusion zones and nothing drawn. */
  exclusionOnly?: boolean;
}

/** Why a pack could not be given a type, for the pilot to act on. */
export type UnknownReason = 'NESTED_FOLDER' | 'EMPTY_FOLDER' | 'NO_SCENERY_FILES';

/** A scenery entry that leads nowhere. */
export interface BrokenLink {
  /**
   * DEAD_SHORTCUT: a Windows `.lnk` whose target is gone. DEAD_LINK: a symlink or junction whose
   * target is gone. MISSING_FOLDER: a line in scenery_packs.ini for a folder that is not there.
   */
  kind: 'DEAD_SHORTCUT' | 'DEAD_LINK' | 'MISSING_FOLDER';
  /** The entry as the pilot knows it: the file or folder name in Custom Scenery. */
  name: string;
  /** Where it points, when that could be read. */
  target?: string;
  /** The line names a folder outside Custom Scenery, often a drive that is not connected. */
  external?: boolean;
}

/** One folder or file in a pack, for the details view. */
export interface SceneryTreeNode {
  name: string;
  dir: boolean;
  sizeBytes: number;
  children?: SceneryTreeNode[];
}

/** What a pack holds on disk; read on request, since sizing an ortho pack takes a while. */
export interface SceneryDetails {
  sizeBytes: number;
  fileCount: number;
  /** The walk stopped at its file limit, so size and count are a lower bound. */
  truncated: boolean;
  /** The pack's top two levels, largest first. */
  tree: SceneryTreeNode[];
}

/**
 * A single scenery entry with classification and state.
 */
export interface SceneryEntry {
  folderName: string;
  fullPath: string;
  enabled: boolean;
  priority: SceneryPriority;
  classification: SceneryClassification;
  originalIndex: number;
  isGlobalAirports?: boolean;
  /** Original path as written in scenery_packs.ini (for absolute/external paths) */
  sceneryPath?: string;
  /** Libraries the pack's tiles reference that no installed package exports. */
  missingLibraries?: string[];
  /** Other packs that declare the same airports or ship the same mesh tiles. */
  conflicts?: import('../scenery/conflicts').SceneryConflicts;
  /** Set on a pack of the Unrecognized tier: what the scan found in its place. */
  unknownReason?: UnknownReason;
  /** Set on a pack that is a link in Custom Scenery: where its files really are. */
  storedAt?: SceneryStorage;
  /** A plain folder in Custom Scenery, which can be renamed or moved to another drive. */
  plainFolder?: boolean;
}

/** Where a linked pack's files are. */
export interface SceneryStorage {
  /** The folder the link leads to. */
  target: string;
  /** The saved install location that folder sits directly inside, or null for the pilot's own link. */
  location: string | null;
}

/** What moving a pack between Custom Scenery and an install location did. */
export interface SceneryRelocateOutcome {
  /** Where the pack's files are now. */
  path: string;
  /** The old copy, when it could not be removed after the move; null when it is gone. */
  leftover: string | null;
}

/** Characters no folder name may hold on Windows, which is the strictest of the three systems. */
const FORBIDDEN_NAME_CHARS = /[<>:"/\\|?*]/;
/** A control character (below U+0020), which Windows refuses too. */
function hasControlChar(name: string): boolean {
  for (let i = 0; i < name.length; i++) if (name.charCodeAt(i) < 32) return true;
  return false;
}
const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * True for a name that is one entry of Custom Scenery (a pack, a link, a shortcut) and
 * nothing above it. Dots inside a name are fine (`KSEA..v2`); only the name `..` climbs.
 */
export function isPackName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 500 &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\')
  );
}

/**
 * True for a name a scenery or aircraft folder can carry on every system: one path part,
 * no reserved character or device name, no trailing dot or space, not a shortcut's name.
 */
export function isValidFolderName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 200 &&
    name === name.trim() &&
    name !== '.' &&
    name !== '..' &&
    !name.endsWith('.') &&
    !FORBIDDEN_NAME_CHARS.test(name) &&
    !hasControlChar(name) &&
    !RESERVED_WINDOWS_NAMES.test(name) &&
    !name.toLowerCase().endsWith('.lnk')
  );
}

/**
 * Parsed line from scenery_packs.ini.
 */
export interface ParsedIniEntry {
  folderName: string;
  fullPath: string;
  enabled: boolean;
  isGlobalAirports: boolean;
  originalLine: string;
  /** Original path as written in the INI (preserved for absolute/external paths) */
  sceneryPath?: string;
}

/**
 * Error types for scenery operations.
 */
export type SceneryError =
  | { code: 'INI_NOT_FOUND'; path: string }
  | { code: 'INI_PARSE_ERROR'; line: number; content: string }
  | { code: 'FOLDER_NOT_FOUND'; folderName: string }
  | { code: 'DSF_INVALID'; path: string; reason: string }
  | { code: 'DSF_COMPRESSED'; path: string }
  | { code: 'WRITE_FAILED'; path: string; reason: string }
  | { code: 'DELETE_FAILED'; path: string; reason: string }
  | FileInUseError
  | { code: 'BACKUP_FAILED'; reason: string }
  /** A new folder name X-Plane or the file system would not take. */
  | { code: 'INVALID_NAME'; name: string }
  /** A pack, link or shortcut of that name is already there. */
  | { code: 'NAME_TAKEN'; name: string }
  /** The pack is a shortcut, sits outside Custom Scenery, or is a link the app did not make. */
  | { code: 'NOT_MOVABLE'; folderName: string }
  /** The install location's drive is not connected. */
  | { code: 'LOCATION_UNAVAILABLE'; path: string }
  /** No link can be made between Custom Scenery and that drive. */
  | { code: 'LINK_UNSUPPORTED'; path: string }
  /** The pack does not fit on the drive it would move to. */
  | { code: 'NO_ROOM'; path: string }
  | { code: 'MOVE_FAILED'; path: string; reason: string };

/**
 * Create default classification for a scenery folder.
 */
export function createDefaultClassification(): SceneryClassification {
  return {
    hasLibraryTxt: false,
    hasEarthNavData: false,
    hasAptDat: false,
    hasPlugins: false,
    hasDsf: false,
    dsfInfo: { parsed: false },
    dsfCount: 0,
    dsfFilenames: [],
    dsfPaths: [],
    libraryExports: [],
  };
}

/**
 * Log text for a SceneryError. The renderer shows `sceneryErrorText` instead.
 */
export function getSceneryErrorMessage(error: SceneryError): string {
  switch (error.code) {
    case 'INI_NOT_FOUND':
      return `scenery_packs.ini not found at ${error.path}`;
    case 'INI_PARSE_ERROR':
      return `Failed to parse line ${error.line}: ${error.content}`;
    case 'FOLDER_NOT_FOUND':
      return `Scenery folder not found: ${error.folderName}`;
    case 'DSF_INVALID':
      return `Invalid DSF file: ${error.reason}`;
    case 'DSF_COMPRESSED':
      return `Compressed DSF not yet supported: ${error.path}`;
    case 'WRITE_FAILED':
      return `Failed to write: ${error.reason}`;
    case 'DELETE_FAILED':
      return `Delete failed: ${error.reason}`;
    case 'FILE_IN_USE':
      return `${error.fileName} is open in another program: ${error.reason}`;
    case 'BACKUP_FAILED':
      return `Backup failed: ${error.reason}`;
    case 'INVALID_NAME':
      return `Not a usable folder name: ${error.name}`;
    case 'NAME_TAKEN':
      return `Name already in use: ${error.name}`;
    case 'NOT_MOVABLE':
      return `Not a plain folder in Custom Scenery: ${error.folderName}`;
    case 'LOCATION_UNAVAILABLE':
      return `Install location not available: ${error.path}`;
    case 'LINK_UNSUPPORTED':
      return `No link can be made to ${error.path}`;
    case 'NO_ROOM':
      return `Not enough room on ${error.path}`;
    case 'MOVE_FAILED':
      return `Move failed: ${error.reason}`;
  }
}

/**
 * Error types for browser operations.
 */
export type BrowserError =
  | { code: 'NOT_FOUND'; path: string }
  | { code: 'SCAN_FAILED'; path: string; reason: string }
  | { code: 'TOGGLE_FAILED'; path: string; reason: string }
  | { code: 'DELETE_FAILED'; path: string; reason: string }
  | FileInUseError
  | { code: 'PATH_TRAVERSAL'; path: string }
  | { code: 'INVALID_INPUT'; field: string }
  /** A new folder name the file system would not take. */
  | { code: 'INVALID_NAME'; name: string }
  /** A folder of that name is already there. */
  | { code: 'NAME_TAKEN'; name: string }
  | { code: 'RENAME_FAILED'; path: string; reason: string };

/** A translation key under `addonManager.<family>.errors` and the values its text quotes. */
export interface AddonErrorText {
  key: string;
  params: Record<string, string | number>;
}

/**
 * The renderer's text for a scenery failure, as an i18n key: the lib never
 * holds a user-facing sentence.
 */
export function sceneryErrorText(error: SceneryError): AddonErrorText {
  const key = `addonManager.scenery.errors.${error.code}`;
  switch (error.code) {
    case 'INI_NOT_FOUND':
    case 'DSF_COMPRESSED':
      return { key, params: { path: error.path } };
    case 'INI_PARSE_ERROR':
      return { key, params: { line: error.line, content: error.content } };
    case 'FOLDER_NOT_FOUND':
      return { key, params: { folderName: error.folderName } };
    case 'DSF_INVALID':
    case 'WRITE_FAILED':
    case 'DELETE_FAILED':
    case 'BACKUP_FAILED':
    case 'MOVE_FAILED':
      return { key, params: { reason: error.reason } };
    case 'FILE_IN_USE':
      return { key, params: { fileName: error.fileName } };
    case 'INVALID_NAME':
    case 'NAME_TAKEN':
      return { key, params: { name: error.name } };
    case 'NOT_MOVABLE':
      return { key, params: { folderName: error.folderName } };
    case 'LOCATION_UNAVAILABLE':
    case 'LINK_UNSUPPORTED':
    case 'NO_ROOM':
      return { key, params: { path: error.path } };
  }
}

/** The renderer's text for an aircraft, plugin or script action that failed, as an i18n key. */
export function browserErrorText(error: BrowserError): AddonErrorText {
  const family = 'addonManager.browser.errors';
  switch (error.code) {
    case 'NOT_FOUND':
    case 'PATH_TRAVERSAL':
      return { key: `${family}.${error.code}`, params: { path: error.path } };
    case 'INVALID_INPUT':
      return { key: `${family}.INVALID_INPUT`, params: { field: error.field } };
    case 'INVALID_NAME':
    case 'NAME_TAKEN':
      return { key: `${family}.${error.code}`, params: { name: error.name } };
    case 'RENAME_FAILED':
      if (isPermissionDenied(error.reason))
        return { key: `${family}.PERMISSION_DENIED`, params: {} };
      return { key: `${family}.RENAME_FAILED`, params: { reason: error.reason } };
    case 'SCAN_FAILED':
      return { key: `${family}.SCAN_FAILED`, params: { reason: error.reason } };
    case 'FILE_IN_USE':
      // X-Plane is the program holding a plugin; saying so is more use than the file name.
      if (isPluginFile(error.fileName) || isInPluginsFolder(error.path)) {
        return { key: `${family}.PLUGIN_IN_USE`, params: {} };
      }
      return { key: `${family}.FILE_IN_USE`, params: { fileName: error.fileName } };
    case 'TOGGLE_FAILED':
      if (isPermissionDenied(error.reason))
        return { key: `${family}.PERMISSION_DENIED`, params: {} };
      return { key: `${family}.TOGGLE_FAILED`, params: { reason: error.reason } };
    case 'DELETE_FAILED':
      if (isPermissionDenied(error.reason))
        return { key: `${family}.PERMISSION_DENIED`, params: {} };
      return { key: `${family}.DELETE_FAILED`, params: { reason: error.reason } };
  }
}

/** EPERM is Windows refusing a protected folder; EACCES is the POSIX spelling of the same. */
function isPermissionDenied(reason: string): boolean {
  return /\b(EPERM|EACCES)\b/.test(reason);
}

/** A plugin binary, enabled (.xpl) or switched off (.xfmp). */
function isPluginFile(fileName: string): boolean {
  return /\.(xpl|xfmp)$/i.test(fileName);
}

/** Inside `Resources/plugins`, where a locked file or folder is one X-Plane has loaded. */
function isInPluginsFolder(filePath: string): boolean {
  return /[\\/]Resources[\\/]plugins[\\/]/i.test(filePath);
}

/**
 * Log text for a BrowserError. The renderer shows `browserErrorText` instead.
 */
export function getBrowserErrorMessage(error: BrowserError): string {
  switch (error.code) {
    case 'NOT_FOUND':
      return `Not found: ${error.path}`;
    case 'SCAN_FAILED':
      return `Scan failed: ${error.reason}`;
    case 'FILE_IN_USE':
      return `${error.fileName} is open in another program: ${error.reason}`;
    case 'TOGGLE_FAILED':
      if (error.reason?.includes('EPERM')) {
        return `Permission denied. Your X-Plane folder is in a protected location that requires administrator access to modify. Try running X-Dispatch as administrator.`;
      }
      return `Toggle failed: ${error.reason}`;
    case 'DELETE_FAILED':
      if (error.reason?.includes('EPERM')) {
        return `Permission denied. Your X-Plane folder is in a protected location that requires administrator access to modify. Try running X-Dispatch as administrator.`;
      }
      return `Delete failed: ${error.reason}`;
    case 'PATH_TRAVERSAL':
      return `Invalid path: ${error.path}`;
    case 'INVALID_INPUT':
      return `Invalid input: ${error.field}`;
    case 'INVALID_NAME':
      return `Not a usable folder name: ${error.name}`;
    case 'NAME_TAKEN':
      return `Name already in use: ${error.name}`;
    case 'RENAME_FAILED':
      return `Rename failed: ${error.reason}`;
  }
}

/**
 * Scanned aircraft information.
 */
export interface AircraftInfo {
  folderName: string; // Relative path from Aircraft root
  displayName: string; // Folder name only
  acfFile: string; // Filename (.acf or .xfma)
  enabled: boolean; // .acf exists = enabled
  hasLiveries: boolean;
  liveryCount: number;
  version?: string;
  updateUrl?: string;
  latestVersion?: string;
  hasUpdate: boolean;
  locked: boolean;
  cfgDisabled?: boolean; // From skunkcrafts_updater.cfg disabled| field
  iconPath?: string; // Full path to icon11.png or icon10.png thumbnail
}

export type PluginPlatform = 'win' | 'mac' | 'lin';

/**
 * Scanned plugin information.
 */
export interface PluginInfo {
  folderName: string;
  displayName: string;
  xplFiles: string[]; // Relative paths to .xpl/.xfmp files
  enabled: boolean; // Any .xpl exists = enabled
  platform: 'win' | 'mac' | 'lin' | 'multi' | 'unknown';
  /** The systems the plugin ships a binary for; empty when its layout does not say. */
  platforms: PluginPlatform[];
  /** The plugin names its systems and this computer's is not among them. */
  missingForSystem: boolean;
  version?: string;
  updateUrl?: string;
  latestVersion?: string;
  hasUpdate: boolean;
  locked: boolean;
  hasScripts: boolean; // FlyWithLua only
  scriptCount: number;
  cfgDisabled?: boolean; // From skunkcrafts_updater.cfg disabled| field
}

/** The plugin a script runs in: FlyWithLua or XPPython3. */
export type ScriptKind = 'lua' | 'python';

/**
 * A script in FlyWithLua/Scripts, or a Python plugin (`PI_*.py`) in PythonPlugins. Either
 * may sit in a folder of its own there, one level down.
 */
export interface LuaScriptInfo {
  /** Path under the scripts folder, `/` between parts: `zoom.lua`, or `Pkg/Pkg.lua`. */
  fileName: string;
  displayName: string; // File name without extension
  enabled: boolean; // .lua / .py = enabled, .xfml / .xfmy = disabled
  kind: ScriptKind;
  /** The script's own folder under the scripts folder, when it has one. */
  folder?: string;
  /** The version in that folder's `skunkcrafts_updater.cfg`. */
  version?: string;
  /** What the script says it is, from the top of its own file. */
  description?: string;
}

/** One livery of one aircraft, for a search across every aircraft. */
export interface AircraftLivery extends LiveryInfo {
  /** The aircraft's folder relative to `Aircraft`. */
  aircraftFolder: string;
  aircraftName: string;
}

/**
 * Livery for an aircraft.
 */
export interface LiveryInfo {
  folderName: string;
  displayName: string;
  iconPath?: string; // Full path to icon, undefined if not found
}

/**
 * Version data parsed from skunkcrafts_updater.cfg or version files.
 */
export interface VersionData {
  version: string;
  updateUrl?: string;
  cfgDisabled?: boolean;
}
