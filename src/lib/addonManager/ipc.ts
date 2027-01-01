// src/lib/addonManager/ipc.ts
// IPC handlers for Addon Manager features
import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { broadcast, handle } from '@/lib/remote/handlerRegistry';
import { toCsv } from '@/lib/utils/format/csv';
import { freeBytes } from '@/lib/utils/fsEntries';
import logger from '@/lib/utils/logger';
import { uuid } from '@/lib/utils/uuid';
import { airportCodes } from '@/lib/xplaneServices/dataService/airports/airportCache';
import { BrowserManager } from './browser';
import type { BrowserError } from './core/types';
import { err } from './core/types';
import { SceneryPriority } from './core/types';
import { type AddonFailureSubject, reportAddonFailure } from './failureReport';
import { installGatewayScenery, readGatewayMarker, removeGatewayScenery } from './gateway';
import { InstallerManager } from './installer';
import type { InstallLocation } from './installer/locations';
import { LocationStore, describeLocations, validateLocation } from './installer/locations';
import type { InstallResult, InstallTask } from './installer/types';
import { AddonNotesStore, NOTE_MODULES, type NoteModule, cleanNote, noteKey } from './notes/store';
import { ProfileManager } from './profiles/ProfileManager';
import { ProfileStore, parseSetup, renameInProfiles } from './profiles/store';
import {
  PROFILE_MODULES,
  PROFILE_NAME_MAX,
  type ProfileError,
  type ProfileModule,
} from './profiles/types';
import { SceneryManager } from './scenery/SceneryManager';

// TODO: Refactor main.ts - move other IPC handlers to separate files based on module:
// - xplane/* handlers -> lib/xplaneData/ipc.ts
// - nav/* handlers -> lib/navData/ipc.ts
// - launcher/* handlers -> lib/launcher/ipc.ts
// - flightplan/* handlers -> lib/flightPlan/ipc.ts

/**
 * Register all Addon Manager IPC handlers.
 * Call this from main.ts during app initialization.
 *
 * @param getXPlanePath - Function to get the current X-Plane path
 */
export interface AddonManagerIpcDeps {
  /** A remote JSON document, fetched with the main process's timeout and size cap. */
  fetchJson: (url: string) => Promise<{ data: string | null; error: string | null }>;
}

/** A pack, link or shortcut name inside Custom Scenery: one path component, nothing above it. */
function isPackName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 500 &&
    !value.includes('..') &&
    !value.includes('/') &&
    !value.includes('\\')
  );
}

/** An id this app made (a UUID): letters, digits and dashes only, so never a path. */
function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value);
}

function isName(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= PROFILE_NAME_MAX * 4
  );
}

/** The kinds of add-on a profile covers, from window input; null when none is valid. */
function parseModules(value: unknown): ProfileModule[] | null {
  if (!Array.isArray(value)) return null;
  const modules = PROFILE_MODULES.filter((module) => value.includes(module));
  return modules.length > 0 ? modules : null;
}

export function registerAddonManagerIPC(
  getXPlanePath: () => string | null,
  deps: AddonManagerIpcDeps
): void {
  let lastBrowsedDir: string | null = null;
  const env = { platform: process.platform, appVersion: app.getVersion() };

  /** `addon:browser:deletePlugin` → `browser.deletePlugin`, the action name Sentry groups by. */
  const actionOf = (channel: string) => channel.replace(/^addon:/, '').replace(':', '.');

  /**
   * Every add-on handler answers `{ ok, error }`. Registering through here files each
   * refused answer to Sentry with its code and reason, so no failure is a bare sentence
   * in the renderer and none is lost. The installer's per-task results are filed below
   * with what the archive was.
   */
  const handleAddon: typeof handle = (channel, fn) =>
    handle(channel, async (event, ...args) => {
      const result = await fn(event, ...args);
      const failure = result as { ok?: boolean; error?: Record<string, unknown> } | null;
      if (failure && failure.ok === false && typeof failure.error?.code === 'string') {
        const { code, reason, message } = failure.error;
        reportAddonFailure(
          {
            action: actionOf(channel),
            code,
            reason:
              typeof reason === 'string'
                ? reason
                : typeof message === 'string'
                  ? message
                  : undefined,
            xplanePath: getXPlanePath(),
          },
          env
        );
      }
      return result;
    });

  const subjectOf = (task: InstallTask): AddonFailureSubject => ({
    addonType: task.addonType,
    archiveFormat: task.archiveFormat,
    archiveName: path.basename(task.sourcePath),
    sizeMb: Math.round(task.estimatedSize / 1_048_576),
    installMode: task.installMode,
    conflictExists: task.conflictExists,
  });

  const reportFailedTasks = (tasks: InstallTask[], results: InstallResult[]) => {
    for (const result of results) {
      if (result.success) continue;
      const task = tasks.find((t) => t.id === result.taskId);
      reportAddonFailure(
        {
          action: 'installer.install',
          code: result.errorCode ?? 'INSTALL_FAILED',
          reason: result.error,
          addon: task ? subjectOf(task) : undefined,
          xplanePath: getXPlanePath(),
        },
        env
      );
    }
  };

  // ===== SCENERY MANAGER =====

  // ---------- Scenery Gateway ----------

  handle('addon:gateway:installed', async (_event, icao: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath || typeof icao !== 'string') return null;
    return readGatewayMarker(xplanePath, airportCodes().header(icao));
  });

  handleAddon(
    'addon:gateway:install',
    async (_event, icao: unknown, sceneryId: unknown, force: unknown = false) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) return { ok: false, error: { code: 'INVALID_INPUT', field: 'xplanePath' } };
      if (typeof icao !== 'string' || typeof sceneryId !== 'number' || typeof force !== 'boolean') {
        return { ok: false, error: { code: 'INVALID_INPUT', field: 'request' } };
      }
      return installGatewayScenery(
        {
          xplanePath,
          fetchScenery: (id) => deps.fetchJson(`https://gateway.x-plane.com/apiv1/scenery/${id}`),
        },
        // The Gateway and its packs name an airport by its apt.dat header ID.
        { icao: airportCodes().header(icao), sceneryId, force }
      );
    }
  );

  handleAddon('addon:gateway:remove', async (_event, icao: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: false, error: { code: 'INVALID_INPUT', field: 'xplanePath' } };
    if (typeof icao !== 'string')
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'icao' } };
    return removeGatewayScenery(xplanePath, airportCodes().header(icao));
  });

  handleAddon('addon:scenery:analyze', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    const manager = new SceneryManager(xplanePath);
    const locations = new LocationStore(app.getPath('userData'), xplanePath).read();
    return manager.analyze({ locationPaths: locations.map((location) => location.path) });
  });

  handleAddon('addon:scenery:sort', async (_event, overrides: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // The user's own tier for some packs: folder name to a priority tier number.
    const tiers = new Set<number>(
      Object.values(SceneryPriority).filter((v) => typeof v === 'number')
    );
    const safeOverrides: Record<string, SceneryPriority> = {};
    if (overrides && typeof overrides === 'object') {
      for (const [name, tier] of Object.entries(overrides as Record<string, unknown>)) {
        if (
          typeof tier === 'number' &&
          tiers.has(tier) &&
          name.length <= 500 &&
          !name.includes('..')
        ) {
          safeOverrides[name] = tier as SceneryPriority;
        }
      }
    }

    const manager = new SceneryManager(xplanePath);

    return manager.locked(async () => {
      const analyzeResult = await manager.analyze();
      if (!analyzeResult.ok) {
        return analyzeResult;
      }

      return manager.save(analyzeResult.value, false, safeOverrides); // Explicit sort requested by user
    });
  });

  handleAddon(
    'addon:scenery:setEnabled',
    async (_event, folderNames: unknown, enabled: unknown) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) {
        return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
      }
      if (
        !Array.isArray(folderNames) ||
        folderNames.length === 0 ||
        folderNames.length > 5000 ||
        !folderNames.every(
          (n) => typeof n === 'string' && n.length > 0 && n.length <= 500 && !n.includes('..')
        ) ||
        typeof enabled !== 'boolean'
      ) {
        return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderNames) } };
      }
      const manager = new SceneryManager(xplanePath);
      return manager.setEnabled(folderNames as string[], enabled);
    }
  );

  handleAddon('addon:scenery:saveOrder', async (_event, folderNames: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (!Array.isArray(folderNames) || !folderNames.every((n) => typeof n === 'string')) {
      return {
        ok: false,
        error: { code: 'WRITE_FAILED', path: '', reason: 'Invalid folder names' },
      };
    }

    // Security: validate no path traversal in any folder name
    if (folderNames.some((n) => n.includes('..') || n.length > 500)) {
      return {
        ok: false,
        error: { code: 'WRITE_FAILED', path: '', reason: 'Invalid folder name' },
      };
    }

    const manager = new SceneryManager(xplanePath);

    return manager.locked(async () => {
      // Get current entries. The INI write only needs names, paths and enabled
      // flags, so skip the folder classification scan.
      const analyzeResult = await manager.analyze({ classify: false });
      if (!analyzeResult.ok) {
        return analyzeResult;
      }

      // Reorder entries based on provided folderNames order
      const entryMap = new Map(analyzeResult.value.map((e) => [e.folderName, e]));
      const reorderedEntries = (folderNames as string[])
        .map((name) => entryMap.get(name))
        .filter((e): e is NonNullable<typeof e> => e !== undefined);

      // Update originalIndex to match new order
      reorderedEntries.forEach((entry, index) => {
        entry.originalIndex = index;
      });

      // Save with preserveOrder=true to keep user's custom ordering
      return manager.save(reorderedEntries, true);
    });
  });

  handleAddon('addon:scenery:toggle', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (
      typeof folderName !== 'string' ||
      folderName.length === 0 ||
      folderName.length > 500 ||
      folderName.includes('..')
    ) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }

    const manager = new SceneryManager(xplanePath);
    return manager.toggle(folderName);
  });

  handleAddon('addon:scenery:delete', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    if (
      typeof folderName !== 'string' ||
      folderName.length === 0 ||
      folderName.length > 500 ||
      folderName.includes('..')
    ) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }

    const manager = new SceneryManager(xplanePath);
    const locations = new LocationStore(app.getPath('userData'), xplanePath).read();
    return manager.deleteScenery(
      folderName,
      locations.map((location) => location.path)
    );
  });

  handleAddon('addon:scenery:move', async (_event, folderName: unknown, direction: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (
      typeof folderName !== 'string' ||
      folderName.length === 0 ||
      folderName.length > 500 ||
      folderName.includes('..')
    ) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }
    if (direction !== 'up' && direction !== 'down') {
      return { ok: false, error: { code: 'WRITE_FAILED', path: '', reason: 'Invalid direction' } };
    }

    const manager = new SceneryManager(xplanePath);
    return manager.move(folderName, direction);
  });

  handleAddon('addon:scenery:backup', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    const manager = new SceneryManager(xplanePath);
    return manager.backup();
  });

  handleAddon('addon:scenery:listBackups', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return [];
    }

    const manager = new SceneryManager(xplanePath);
    return manager.listBackups();
  });

  handleAddon('addon:scenery:restore', async (_event, backupPath: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (
      typeof backupPath !== 'string' ||
      backupPath.length === 0 ||
      backupPath.length > 1000 ||
      backupPath.includes('..')
    ) {
      return {
        ok: false,
        error: { code: 'WRITE_FAILED', path: String(backupPath), reason: 'Invalid path' },
      };
    }

    const manager = new SceneryManager(xplanePath);
    return manager.restore(backupPath);
  });

  handleAddon('addon:scenery:brokenLinks', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: true, value: [] };
    return new SceneryManager(xplanePath).brokenLinks();
  });

  handleAddon('addon:scenery:removeBrokenLink', async (_event, name: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }
    if (!isPackName(name)) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(name) } };
    }
    return new SceneryManager(xplanePath).removeBrokenLink(name);
  });

  handleAddon('addon:scenery:deletePlan', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }
    if (!isPackName(folderName)) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }
    const locations = new LocationStore(app.getPath('userData'), xplanePath).read();
    return new SceneryManager(xplanePath).deletePlan(
      folderName,
      locations.map((location) => location.path)
    );
  });

  handleAddon('addon:scenery:details', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }
    if (!isPackName(folderName)) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }
    return new SceneryManager(xplanePath).details(folderName);
  });

  // A renamed folder keeps what the app knows it by: its state in every profile and its note.
  const followRename = (
    xplanePath: string,
    module: 'scenery' | 'aircraft',
    from: string,
    to: string
  ) => {
    const appData = app.getPath('userData');
    try {
      new ProfileStore(appData, xplanePath).update((current) =>
        renameInProfiles(current, module, from, to)
      );
      new AddonNotesStore(appData, xplanePath).rename(noteKey(module, from), noteKey(module, to));
    } catch (e) {
      logger.addon.warn(`Renamed ${from}, but its profiles or note could not be updated`, e);
    }
  };

  handleAddon('addon:scenery:rename', async (_event, folderName: unknown, newName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
    }
    if (!isPackName(folderName)) {
      return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
    }
    if (typeof newName !== 'string') {
      return { ok: false, error: { code: 'INVALID_NAME', name: String(newName) } };
    }
    const result = await new SceneryManager(xplanePath).rename(folderName, newName);
    if (result.ok) {
      logger.addon.info(`Scenery pack renamed: ${folderName} to ${newName}`);
      followRename(xplanePath, 'scenery', folderName, newName);
    }
    return result;
  });

  // `locationId` names a saved install location; null brings the pack back.
  handleAddon(
    'addon:scenery:relocate',
    async (_event, folderName: unknown, locationId: unknown) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) {
        return { ok: false, error: { code: 'INI_NOT_FOUND', path: 'X-Plane path not configured' } };
      }
      if (!isPackName(folderName)) {
        return { ok: false, error: { code: 'FOLDER_NOT_FOUND', folderName: String(folderName) } };
      }
      const locations = new LocationStore(app.getPath('userData'), xplanePath).read();
      let destination: string | null = null;
      if (locationId !== null) {
        const location = locations.find((candidate) => candidate.id === locationId);
        if (!location) {
          return { ok: false, error: { code: 'LOCATION_UNAVAILABLE', path: String(locationId) } };
        }
        destination = location.path;
      }
      logger.addon.info(
        `Moving scenery pack ${folderName} ${destination ? `to ${destination}` : 'back into Custom Scenery'}`
      );
      const started = Date.now();
      const result = await new SceneryManager(xplanePath).relocate(
        folderName,
        destination,
        locations.map((location) => location.path)
      );
      const seconds = Math.round((Date.now() - started) / 1000);
      if (result.ok) logger.addon.info(`Moved ${folderName} in ${seconds} s`);
      else
        logger.addon.warn(`Move of ${folderName} failed after ${seconds} s: ${result.error.code}`);
      return result;
    }
  );

  // ===== NOTES =====

  const isNoteModule = (value: unknown): value is NoteModule =>
    NOTE_MODULES.includes(value as NoteModule);

  handleAddon('addon:notes:list', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: true, value: {} };
    return { ok: true, value: new AddonNotesStore(app.getPath('userData'), xplanePath).read() };
  });

  handleAddon(
    'addon:notes:set',
    async (_event, module: unknown, folderName: unknown, input: unknown) => {
      const xplanePath = getXPlanePath();
      const note = cleanNote(input);
      if (
        !xplanePath ||
        !isNoteModule(module) ||
        typeof folderName !== 'string' ||
        folderName.length === 0 ||
        folderName.length > 500 ||
        !note
      ) {
        return err({ code: 'INVALID_INPUT', field: 'note' } as BrowserError);
      }
      try {
        const store = new AddonNotesStore(app.getPath('userData'), xplanePath);
        return { ok: true, value: store.set(noteKey(module, folderName), note) };
      } catch (e) {
        logger.addon.warn('Could not save the add-on notes', e);
        return err({ code: 'INVALID_INPUT', field: 'note' } as BrowserError);
      }
    }
  );

  // ===== LIST EXPORT =====

  // The window sends the rows it shows; the file goes where the pilot says in this process.
  handleAddon('addon:exportCsv', async (_event, kind: unknown, rows: unknown) => {
    const isCell = (cell: unknown) =>
      typeof cell === 'number' ||
      typeof cell === 'boolean' ||
      (typeof cell === 'string' && cell.length <= 4000);
    if (
      !isNoteModule(kind) ||
      !Array.isArray(rows) ||
      rows.length > 50_000 ||
      !rows.every((row) => Array.isArray(row) && row.length <= 40 && row.every(isCell))
    ) {
      return err({ code: 'INVALID_INPUT', field: 'rows' } as BrowserError);
    }
    const { dialog, BrowserWindow } = await import('electron');
    const options: Electron.SaveDialogOptions = {
      defaultPath: `x-plane-${kind}-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    };
    const win = BrowserWindow.getFocusedWindow();
    const picked = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (picked.canceled || !picked.filePath) return { ok: true, value: null };
    try {
      // The byte-order mark makes Excel read the file as UTF-8.
      await fs.promises.writeFile(
        picked.filePath,
        `\uFEFF${toCsv(rows as (string | number | boolean)[][])}`,
        'utf-8'
      );
    } catch (e) {
      logger.addon.warn('Could not write the exported list', e);
      return err({ code: 'INVALID_INPUT', field: 'file' } as BrowserError);
    }
    return { ok: true, value: picked.filePath };
  });

  // ===== PROFILES =====

  const profileManager = (): ProfileManager | null => {
    const xplanePath = getXPlanePath();
    return xplanePath ? new ProfileManager(xplanePath, app.getPath('userData')) : null;
  };
  const noInstall = err({ code: 'INVALID_INPUT', field: 'xplanePath' } as ProfileError);
  const badInput = (field: string) => err({ code: 'INVALID_INPUT', field } as ProfileError);

  handleAddon('addon:profiles:state', async () => {
    const manager = profileManager();
    return manager
      ? manager.state()
      : { profiles: [], preferenceSets: [], hasPrevious: false, activeProfileId: null };
  });

  handleAddon('addon:profiles:create', async (_event, input: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    const request = input as { name?: unknown; modules?: unknown; preferenceSetId?: unknown };
    const modules = parseModules(request?.modules);
    if (!isName(request?.name)) return badInput('name');
    if (!modules) return badInput('modules');
    return manager.create({
      name: request.name,
      modules,
      preferenceSetId: isId(request.preferenceSetId) ? request.preferenceSetId : null,
    });
  });

  handleAddon('addon:profiles:update', async (_event, id: unknown, patch: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    if (!isId(id)) return badInput('id');
    const request = (patch ?? {}) as { name?: unknown; preferenceSetId?: unknown };
    if (request.name !== undefined && !isName(request.name)) return badInput('name');
    return manager.update(id, {
      ...(typeof request.name === 'string' ? { name: request.name } : {}),
      ...(request.preferenceSetId === null || isId(request.preferenceSetId)
        ? { preferenceSetId: request.preferenceSetId }
        : {}),
    });
  });

  handleAddon('addon:profiles:recapture', async (_event, id: unknown, modules: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    const parsed = parseModules(modules);
    if (!isId(id)) return badInput('id');
    if (!parsed) return badInput('modules');
    return manager.recapture(id, parsed);
  });

  handleAddon('addon:profiles:delete', async (_event, id: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    if (!isId(id)) return badInput('id');
    return manager.remove(id);
  });

  handleAddon('addon:profiles:apply', async (_event, target: unknown, remember: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    const setup = typeof target === 'string' ? null : parseSetup(target);
    if (typeof target === 'string' ? !isId(target) : !setup) return badInput('target');
    const outcome = await manager.apply(typeof target === 'string' ? target : setup!, {
      remember: remember === true,
    });
    if (outcome.ok) {
      const { changed, locked, failed } = outcome.value;
      logger.addon.info(
        `Profile applied: ${changed.scenery} scenery, ${changed.plugins} plugins, ${changed.scripts} scripts, ${changed.aircraft} aircraft switched; ${locked.length} locked, ${failed.length} failed`
      );
    }
    return outcome;
  });

  handleAddon('addon:profiles:restorePrevious', async () => {
    const manager = profileManager();
    if (!manager) return noInstall;
    return manager.restorePrevious();
  });

  handleAddon('addon:profiles:forgetPrevious', async () => {
    const manager = profileManager();
    if (!manager) return noInstall;
    return manager.forgetPrevious();
  });

  handleAddon('addon:preferences:save', async (_event, name: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    if (!isName(name)) return badInput('name');
    return manager.savePreferences(name);
  });

  handleAddon('addon:preferences:apply', async (_event, id: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    if (!isId(id)) return badInput('id');
    return manager.applyPreferences(id);
  });

  handleAddon('addon:preferences:delete', async (_event, id: unknown) => {
    const manager = profileManager();
    if (!manager) return noInstall;
    if (!isId(id)) return badInput('id');
    return manager.deletePreferences(id);
  });

  // ===== BROWSER: AIRCRAFT =====

  handleAddon('addon:browser:scanAircraft', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError,
      };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return { ok: true, value: await manager.scanAircraft() };
  });

  handleAddon('addon:browser:toggleAircraft', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return err({ code: 'INVALID_INPUT', field: 'folderName' } as BrowserError);
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return manager.toggleAircraft(folderName);
  });

  handleAddon('addon:browser:deleteAircraft', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return err({ code: 'INVALID_INPUT', field: 'folderName' } as BrowserError);
    }
    logger.addon.info(`Deleting aircraft: ${folderName}`);
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    const result = manager.deleteAircraft(folderName);
    if (!result.ok) {
      logger.addon.warn(`Failed to delete aircraft ${folderName}: ${result.error.code}`);
    }
    return result;
  });

  handleAddon('addon:browser:lockAircraft', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError,
      };
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'folderName' } as BrowserError };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return { ok: true, value: manager.lockAircraft(folderName) };
  });

  // ===== BROWSER: PLUGINS =====

  handleAddon('addon:browser:scanPlugins', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError,
      };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return { ok: true, value: await manager.scanPlugins() };
  });

  handleAddon('addon:browser:togglePlugin', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return err({ code: 'INVALID_INPUT', field: 'folderName' } as BrowserError);
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return manager.togglePlugin(folderName);
  });

  handleAddon('addon:browser:deletePlugin', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return err({ code: 'INVALID_INPUT', field: 'folderName' } as BrowserError);
    }
    logger.addon.info(`Deleting plugin: ${folderName}`);
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    const result = manager.deletePlugin(folderName);
    if (!result.ok) {
      logger.addon.warn(`Failed to delete plugin ${folderName}: ${result.error.code}`);
    }
    return result;
  });

  handleAddon('addon:browser:lockPlugin', async (_event, folderName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError,
      };
    }
    if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'folderName' } as BrowserError };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return { ok: true, value: manager.lockPlugin(folderName) };
  });

  // ===== BROWSER: LIVERIES =====

  handleAddon('addon:browser:scanLiveries', async (_event, aircraftFolder: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError,
      };
    }
    if (
      typeof aircraftFolder !== 'string' ||
      aircraftFolder.length === 0 ||
      aircraftFolder.length > 500
    ) {
      return {
        ok: false,
        error: { code: 'INVALID_INPUT', field: 'aircraftFolder' } as BrowserError,
      };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return manager.scanLiveries(aircraftFolder);
  });

  handle(
    'addon:browser:deleteLivery',
    async (_event, aircraftFolder: unknown, liveryFolder: unknown) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) {
        return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
      }
      if (
        typeof aircraftFolder !== 'string' ||
        typeof liveryFolder !== 'string' ||
        aircraftFolder.length === 0 ||
        aircraftFolder.length > 500 ||
        liveryFolder.length === 0 ||
        liveryFolder.length > 255
      ) {
        return err({ code: 'INVALID_INPUT', field: 'folder' } as BrowserError);
      }
      logger.addon.info(`Deleting livery: ${liveryFolder} from ${aircraftFolder}`);
      const appDataPath = app.getPath('userData');
      const manager = new BrowserManager(xplanePath, appDataPath);
      const result = manager.deleteLivery(aircraftFolder, liveryFolder);
      if (!result.ok) {
        logger.addon.warn(`Failed to delete livery: ${result.error.code}`);
      }
      return result;
    }
  );

  handleAddon('addon:browser:scanAllLiveries', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: true, value: [] };
    const manager = new BrowserManager(xplanePath, app.getPath('userData'));
    return { ok: true, value: await manager.scanAllLiveries() };
  });

  handleAddon(
    'addon:browser:renameAircraft',
    async (_event, folderName: unknown, newName: unknown) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) {
        return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
      }
      if (typeof folderName !== 'string' || folderName.length === 0 || folderName.length > 500) {
        return err({ code: 'INVALID_INPUT', field: 'folderName' } as BrowserError);
      }
      if (typeof newName !== 'string') {
        return err({ code: 'INVALID_NAME', name: String(newName) } as BrowserError);
      }
      const manager = new BrowserManager(xplanePath, app.getPath('userData'));
      const result = manager.renameAircraft(folderName, newName);
      if (result.ok) {
        logger.addon.info(`Aircraft renamed: ${folderName} to ${result.value}`);
        followRename(xplanePath, 'aircraft', folderName, result.value);
      }
      return result;
    }
  );

  // ===== BROWSER: LUA SCRIPTS =====

  handleAddon('addon:browser:scanLuaScripts', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: true, value: [] };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return { ok: true, value: manager.scanLuaScripts() };
  });

  handleAddon('addon:browser:toggleLuaScript', async (_event, fileName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof fileName !== 'string' || fileName.length === 0 || fileName.length > 520) {
      return err({ code: 'INVALID_INPUT', field: 'fileName' } as BrowserError);
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    return manager.toggleLuaScript(fileName);
  });

  handleAddon('addon:browser:deleteLuaScript', async (_event, fileName: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return err({ code: 'NOT_FOUND', path: 'X-Plane path not configured' } as BrowserError);
    }
    if (typeof fileName !== 'string' || fileName.length === 0 || fileName.length > 520) {
      return err({ code: 'INVALID_INPUT', field: 'fileName' } as BrowserError);
    }
    logger.addon.info(`Deleting Lua script: ${fileName}`);
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    const result = manager.deleteLuaScript(fileName);
    if (!result.ok) {
      logger.addon.warn(`Failed to delete Lua script ${fileName}: ${result.error.code}`);
    }
    return result;
  });

  // ===== BROWSER: UPDATES =====

  handleAddon('addon:browser:checkAircraftUpdates', async (_event, aircraft: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: true, value: [] };
    }
    if (!Array.isArray(aircraft)) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'aircraft' } as BrowserError };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    await manager.checkAircraftUpdates(aircraft);
    return { ok: true, value: aircraft };
  });

  handleAddon('addon:browser:checkPluginUpdates', async (_event, plugins: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: true, value: [] };
    }
    if (!Array.isArray(plugins)) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'plugins' } as BrowserError };
    }
    const appDataPath = app.getPath('userData');
    const manager = new BrowserManager(xplanePath, appDataPath);
    await manager.checkPluginUpdates(plugins);
    return { ok: true, value: plugins };
  });

  // ===== BROWSER: ICONS =====

  handleAddon('addon:browser:getAircraftIcon', async (_event, iconPath: unknown) => {
    if (typeof iconPath !== 'string' || !iconPath || iconPath.length > 1000) {
      return null;
    }

    // Security: only allow paths within X-Plane Aircraft folder
    const xplanePath = getXPlanePath();
    if (!xplanePath) return null;

    const aircraftDir = path.join(xplanePath, 'Aircraft');
    const resolvedPath = path.resolve(iconPath);
    if (!resolvedPath.startsWith(aircraftDir)) {
      logger.security.warn(`Icon path traversal blocked: ${iconPath}`);
      return null;
    }

    try {
      const buffer = await fs.promises.readFile(resolvedPath);
      const base64 = buffer.toString('base64');
      return `data:image/png;base64,${base64}`;
    } catch {
      return null;
    }
  });

  // ===== INSTALLER =====

  handleAddon('addon:installer:browse', async () => {
    const { dialog, BrowserWindow } = await import('electron');
    const mainWindow = BrowserWindow.getFocusedWindow();

    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Select Addon Archives',
      filters: [
        { name: 'Archive Files', extensions: ['zip', '7z', 'rar', '001'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile', 'multiSelections'],
      defaultPath: lastBrowsedDir ?? undefined,
    };

    try {
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: true, value: [] };
      }

      const firstPath = result.filePaths[0];
      if (firstPath) lastBrowsedDir = path.dirname(firstPath);

      return { ok: true, value: result.filePaths };
    } catch (e) {
      return { ok: false, error: { code: 'BROWSE_FAILED', reason: String(e) } };
    }
  });

  handleAddon(
    'addon:installer:analyze',
    async (_event, filePaths: unknown, passwords: unknown = undefined) => {
      const xplanePath = getXPlanePath();
      if (!xplanePath) {
        return { ok: false, error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } };
      }

      // Validate input
      if (!Array.isArray(filePaths) || !filePaths.every((p) => typeof p === 'string')) {
        return { ok: false, error: { code: 'INVALID_INPUT', field: 'filePaths' } };
      }
      if (
        passwords !== undefined &&
        (typeof passwords !== 'object' ||
          passwords === null ||
          !Object.values(passwords).every((v) => typeof v === 'string'))
      ) {
        return { ok: false, error: { code: 'INVALID_INPUT', field: 'passwords' } };
      }

      // Security: validate paths
      for (const filePath of filePaths) {
        if (filePath.includes('..') || filePath.length > 1000) {
          logger.security.warn(`Path traversal attempt in installer analyze: ${filePath}`);
          return { ok: false, error: { code: 'PATH_TRAVERSAL', path: filePath } };
        }
      }

      try {
        logger.addon.debug(`Analyzing ${filePaths.length} archive(s)`);
        const manager = new InstallerManager(xplanePath);
        // Awaited here so a thrown error lands in this catch, not in the renderer
        return await manager.analyze(
          filePaths as string[],
          (passwords ?? {}) as Record<string, string>
        );
      } catch (e) {
        logger.addon.error('Analyze failed', e);
        return { ok: false, error: { code: 'EXTRACTION_FAILED', path: '', reason: String(e) } };
      }
    }
  );

  handleAddon('addon:installer:locations:list', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: true, value: { locations: [], customSceneryFreeBytes: null } };
    const store = new LocationStore(app.getPath('userData'), xplanePath);
    return {
      ok: true,
      value: {
        locations: await describeLocations(store.read()),
        customSceneryFreeBytes: await freeBytes(path.join(xplanePath, 'Custom Scenery')),
      },
    };
  });

  // The folder comes from a picker in this process, never from the window.
  handleAddon('addon:installer:locations:add', async () => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) return { ok: false, error: 'LOCATION_NOT_FOUND' };
    const { dialog, BrowserWindow } = await import('electron');
    const mainWindow = BrowserWindow.getFocusedWindow();
    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
    };
    const picked = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    const dir = picked.filePaths[0];
    if (picked.canceled || !dir) return { ok: true, value: null };

    const store = new LocationStore(app.getPath('userData'), xplanePath);
    const valid = await validateLocation(xplanePath, dir, store.read());
    if (!valid.ok) {
      logger.addon.info(`Install location refused (${valid.error}): ${dir}`);
      return valid;
    }
    const location: InstallLocation = { id: uuid(), path: valid.value };
    try {
      store.update((current) => [...current, location]);
    } catch (e) {
      logger.addon.warn('Could not save the install locations', e);
      return { ok: false, error: 'LOCATION_SAVE_FAILED' };
    }
    logger.addon.info(`Install location added: ${location.path}`);
    return { ok: true, value: location.id };
  });

  // Forgets the folder; packs already installed there and their links stay.
  handleAddon('addon:installer:locations:remove', async (_event, id: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath || typeof id !== 'string') return { ok: false, error: 'LOCATION_NOT_FOUND' };
    const store = new LocationStore(app.getPath('userData'), xplanePath);
    if (!store.read().some((location) => location.id === id)) {
      return { ok: false, error: 'LOCATION_NOT_FOUND' };
    }
    try {
      store.update((current) => current.filter((location) => location.id !== id));
    } catch (e) {
      logger.addon.warn('Could not save the install locations', e);
      return { ok: false, error: 'LOCATION_SAVE_FAILED' };
    }
    return { ok: true, value: null };
  });

  handleAddon('addon:installer:prepareInstall', async (_event, items: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (!Array.isArray(items)) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'items' } };
    }

    try {
      const manager = new InstallerManager(xplanePath);
      const tasks = manager.prepareInstallTasks(items);
      return { ok: true, value: tasks };
    } catch (e) {
      return { ok: false, error: { code: 'INSTALL_FAILED', path: '', reason: String(e) } };
    }
  });

  handleAddon('addon:installer:install', async (_event, tasks: unknown) => {
    const xplanePath = getXPlanePath();
    if (!xplanePath) {
      return { ok: false, error: { code: 'NOT_FOUND', path: 'X-Plane path not configured' } };
    }

    // Validate input
    if (!Array.isArray(tasks)) {
      return { ok: false, error: { code: 'INVALID_INPUT', field: 'tasks' } };
    }

    // Security: validate task paths
    for (const task of tasks) {
      if (typeof task !== 'object' || task === null) {
        return { ok: false, error: { code: 'INVALID_INPUT', field: 'task' } };
      }
      const t = task as Record<string, unknown>;
      if (
        typeof t.sourcePath !== 'string' ||
        t.sourcePath.includes('..') ||
        typeof t.targetPath !== 'string' ||
        t.targetPath.includes('..')
      ) {
        logger.security.warn(`Path traversal attempt in install task: ${t.sourcePath}`);
        return { ok: false, error: { code: 'PATH_TRAVERSAL', path: String(t.sourcePath) } };
      }
    }

    try {
      logger.addon.info(`Installing ${tasks.length} addon(s)`);
      const manager = new InstallerManager(xplanePath);
      const { BrowserWindow } = await import('electron');

      try {
        const result = await manager.install(tasks as never[], {
          locations: new LocationStore(app.getPath('userData'), xplanePath).read(),
          onProgress: (progress) => {
            // Send progress to all windows, mirrored on the taskbar icon
            broadcast('addon:installer:progress', progress);
            BrowserWindow.getAllWindows().forEach((win) => {
              win.setProgressBar(progress.overallPercent / 100);
            });
          },
        });

        if (result.ok) {
          const succeeded = result.value.filter((r) => r.success).length;
          const failed = result.value.filter((r) => !r.success).length;
          logger.addon.info(`Installation complete: ${succeeded} succeeded, ${failed} failed`);
          reportFailedTasks(tasks as InstallTask[], result.value);
        }

        return result;
      } finally {
        BrowserWindow.getAllWindows().forEach((win) => win.setProgressBar(-1));
      }
    } catch (e) {
      logger.addon.error('Installation failed', e);
      return { ok: false, error: { code: 'INSTALL_FAILED', path: '', reason: String(e) } };
    }
  });
}
