// src/lib/addonManager/scenery/SceneryManager.ts
import * as fs from 'fs';
import * as path from 'path';
import { mapWithConcurrency } from '@/lib/utils/async';
import { errorMessage } from '@/lib/utils/errors';
import logger from '@/lib/utils/logger';
import { resolveLnkSync } from '@/lib/utils/resolveLnk';
import { REMOVE_TREE, fileInUseError } from '../core/fileErrors';
import {
  type ParsedIniEntry,
  type Result,
  type SceneryEntry,
  type SceneryError,
  SceneryPriority,
  createDefaultClassification,
  err,
  ok,
} from '../core/types';
import { classifyScenery } from './classifier';
import { findSceneryConflicts } from './conflicts';
import { scanSceneryFolder } from './folderScanner';
import {
  GLOBAL_AIRPORTS_MARKER,
  backupSceneryPacksIni,
  parseSceneryPacksIni,
  writeSceneryPacksIni,
} from './iniParser';
import type { LibraryIndex } from './missingLibraries';
import { buildLibraryIndex, missingLibrariesFor, ownFileChecker } from './missingLibraries';

/** Folder scans are I/O bound; a small pool keeps a large Custom Scenery
 * rescan fast without flooding the libuv threadpool. */
const SCAN_CONCURRENCY = 8;

interface AnalyzeOptions {
  /**
   * When false, folders are not scanned or classified — entries carry a
   * default classification. Mutations that only rewrite the INI (toggle,
   * delete, saveOrder) use this: the INI writer needs folder name, enabled
   * flag and scenery path, and the renderer refetches a fully classified
   * list right after anyway.
   */
  classify?: boolean;
}

export class SceneryManager {
  private readonly xplanePath: string;
  private readonly customSceneryPath: string;
  private readonly iniPath: string;
  private readonly backupDir: string;

  /**
   * One write at a time per scenery_packs.ini. Every change is a read of the
   * file, an edit and a rewrite; two of them overlapping (toggles sent in
   * quick succession, a toggle during an auto sort) would each rewrite from
   * their own stale read and the earlier change would be lost.
   */
  private static readonly writeQueues = new Map<string, Promise<unknown>>();

  /** Run `fn` after every earlier change to this INI has finished. */
  async locked<T>(fn: () => Promise<T>): Promise<T> {
    const previous = SceneryManager.writeQueues.get(this.iniPath) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    SceneryManager.writeQueues.set(
      this.iniPath,
      run.catch(() => undefined)
    );
    return run;
  }

  constructor(xplanePath: string) {
    this.xplanePath = xplanePath;
    this.customSceneryPath = path.join(xplanePath, 'Custom Scenery');
    this.iniPath = path.join(this.customSceneryPath, 'scenery_packs.ini');
    this.backupDir = path.join(xplanePath, 'Output', 'scenery_backups');
  }

  /**
   * Analyze all scenery: read INI, scan folders, classify.
   * Returns entries in INI file order (preserves user's custom order).
   * Use sort() explicitly if you want priority-based ordering.
   */
  async analyze(options?: AnalyzeOptions): Promise<Result<SceneryEntry[], SceneryError>> {
    const classify = options?.classify ?? true;

    // Parse INI
    const parseResult = parseSceneryPacksIni(this.iniPath, this.customSceneryPath);
    if (!parseResult.ok) {
      return parseResult;
    }

    // Collect all INI entries including *GLOBAL_AIRPORTS*, then scan the
    // folders through a small worker pool — one pack at a time was fine when
    // the scan was synchronous, but async scans overlap their disk I/O.
    const slots: (SceneryEntry | null)[] = [];
    const pendingEntries: { iniEntry: ParsedIniEntry; slot: number; index: number }[] = [];
    const staleNames = new Set<string>();

    for (let i = 0; i < parseResult.value.length; i++) {
      const iniEntry = parseResult.value[i];
      if (!iniEntry) continue;

      // Include *GLOBAL_AIRPORTS* as a special entry
      if (iniEntry.isGlobalAirports) {
        slots.push({
          folderName: GLOBAL_AIRPORTS_MARKER,
          fullPath: '',
          enabled: iniEntry.enabled,
          priority: SceneryPriority.DefaultAirport,
          classification: createDefaultClassification(),
          originalIndex: i,
          isGlobalAirports: true,
        });
        continue;
      }

      if (!fs.existsSync(iniEntry.fullPath)) {
        // Only mark relative (Custom Scenery/) entries as stale.
        // Absolute paths (external drives) may just be unmounted — never auto-remove them.
        if (!iniEntry.sceneryPath) {
          staleNames.add(iniEntry.folderName);
        }
        continue;
      }
      pendingEntries.push({ iniEntry, slot: slots.length, index: i });
      slots.push(null);
    }

    // Detect folders in Custom Scenery/ that aren't in the INI yet
    // (shown in UI but NOT written to INI — only explicit user saves modify the file)
    const knownFolders = new Set(parseResult.value.map((e) => e.folderName));
    staleNames.forEach((name) => knownFolders.add(name)); // don't re-add removed ones

    try {
      if (fs.existsSync(this.customSceneryPath)) {
        const dirEntries = fs.readdirSync(this.customSceneryPath, { withFileTypes: true });
        for (const dirEntry of dirEntries) {
          // Skip hidden folders and common non-scenery dirs
          if (dirEntry.name.startsWith('.') || dirEntry.name === '__MACOSX') continue;

          if (dirEntry.isDirectory() || dirEntry.isSymbolicLink()) {
            if (knownFolders.has(dirEntry.name)) continue;
            const fullPath = path.join(this.customSceneryPath, dirEntry.name);
            const iniEntry: ParsedIniEntry = {
              folderName: dirEntry.name,
              fullPath,
              enabled: true,
              isGlobalAirports: false,
              originalLine: '',
            };
            pendingEntries.push({ iniEntry, slot: slots.length, index: slots.length });
            slots.push(null);
            // Track so a same-named .lnk later in the walk doesn't re-add.
            knownFolders.add(dirEntry.name);
            continue;
          }

          // Windows shell shortcut (.lnk): resolve target and treat as a virtual
          // scenery folder. Real folders with the same display name win because
          // they're encountered first; we de-dup via knownFolders.
          if (dirEntry.isFile() && dirEntry.name.toLowerCase().endsWith('.lnk')) {
            const lnkPath = path.join(this.customSceneryPath, dirEntry.name);
            const resolved = resolveLnkSync(lnkPath);
            if (!resolved.ok) {
              // Per shortcut at info; customSceneryLoader files the one summary line.
              logger.addon.info(
                `scenery: unresolved shortcut ${dirEntry.name} (${resolved.reason})`
              );
              continue;
            }
            try {
              if (!fs.statSync(resolved.targetPath).isDirectory()) {
                logger.addon.warn(
                  `scenery: shortcut target is not a directory: ${dirEntry.name} → ${resolved.targetPath}`
                );
                continue;
              }
            } catch {
              logger.addon.warn(
                `scenery: shortcut target missing: ${dirEntry.name} → ${resolved.targetPath}`
              );
              continue;
            }
            const folderName = dirEntry.name.replace(/\.lnk$/i, '');
            // Dedup against both forms: a real folder named `Heathrow` already
            // claimed the slot, OR an INI entry referenced `Heathrow.lnk` directly.
            if (knownFolders.has(folderName) || knownFolders.has(dirEntry.name)) continue;
            knownFolders.add(folderName);
            knownFolders.add(dirEntry.name);
            const iniEntry: ParsedIniEntry = {
              folderName,
              fullPath: resolved.targetPath,
              enabled: true,
              isGlobalAirports: false,
              originalLine: '',
            };
            pendingEntries.push({ iniEntry, slot: slots.length, index: slots.length });
            slots.push(null);
          }
        }
      }
    } catch {
      // Non-critical — new folders will be picked up by X-Plane on next launch
    }

    // Every library's exports, read once: each pack's tiles are checked against them.
    // Packs outside Custom Scenery (external drives, shortcuts) count too.
    const libraries = classify
      ? await buildLibraryIndex(
          this.xplanePath,
          pendingEntries.map((item) => item.iniEntry.fullPath)
        )
      : null;

    const processed = await mapWithConcurrency(pendingEntries, SCAN_CONCURRENCY, (item) =>
      this.processEntry(item.iniEntry, item.index, classify, libraries)
    );
    processed.forEach((entry, i) => {
      slots[pendingEntries[i]!.slot] = entry;
    });

    // Return in INI file order (analyze is read-only — never writes to the INI)
    const entries = slots.filter((e): e is SceneryEntry => e !== null);
    if (classify) {
      const conflicts = findSceneryConflicts(entries);
      for (const entry of entries) {
        const found = conflicts.get(entry.folderName);
        if (found) entry.conflicts = found;
      }
    }
    return ok(entries);
  }

  /**
   * Process a single INI entry: scan folder, classify.
   * Note: DefaultAirport tier is ONLY for *GLOBAL_AIRPORTS* marker, not real folders.
   */
  private async processEntry(
    iniEntry: ParsedIniEntry,
    index: number,
    classify = true,
    libraries: LibraryIndex | null = null
  ): Promise<SceneryEntry> {
    let classification = createDefaultClassification();
    let missingLibraries: string[] | undefined;

    if (classify) {
      // If the INI references a .lnk file directly, resolve to its target
      // before classifying. The displayed folderName stays as the .lnk name
      // because that's what scenery_packs.ini knows about.
      let scanPath = iniEntry.fullPath;
      try {
        if (
          iniEntry.fullPath.toLowerCase().endsWith('.lnk') &&
          fs.statSync(iniEntry.fullPath).isFile()
        ) {
          const resolved = resolveLnkSync(iniEntry.fullPath);
          if (resolved.ok && fs.existsSync(resolved.targetPath)) {
            scanPath = resolved.targetPath;
          }
        }
      } catch {
        // Fall through with the original path — classification will likely
        // come back empty, which is fine.
      }

      classification = await scanSceneryFolder(scanPath);

      if (libraries && classification.dsfPaths.length > 0) {
        missingLibraries = await missingLibrariesFor({
          dsfPaths: classification.dsfPaths,
          hasOwnFile: ownFileChecker(scanPath),
          index: libraries,
        });
      }
    }

    const priority = classifyScenery(iniEntry.folderName, classification);

    return {
      folderName: iniEntry.folderName,
      fullPath: iniEntry.fullPath,
      enabled: iniEntry.enabled,
      priority,
      classification,
      originalIndex: index,
      sceneryPath: iniEntry.sceneryPath,
      ...(missingLibraries && missingLibraries.length > 0 ? { missingLibraries } : {}),
    };
  }

  /**
   * Sort entries by priority, stable within same tier. A pack the user filed under
   * another tier sorts by that tier.
   */
  sort(entries: SceneryEntry[], overrides: Record<string, SceneryPriority> = {}): SceneryEntry[] {
    const tierOf = (entry: SceneryEntry) => overrides[entry.folderName] ?? entry.priority;
    return [...entries].sort((a, b) => {
      // Primary: by priority (lower = higher in file)
      const tierA = tierOf(a);
      const tierB = tierOf(b);
      if (tierA !== tierB) {
        return tierA - tierB;
      }
      // Secondary: preserve original order within same tier
      return a.originalIndex - b.originalIndex;
    });
  }

  /**
   * Save entries to INI file.
   * Creates backup first.
   * @param entries - Entries to save
   * @param preserveOrder - If true, don't auto-sort (for custom ordering)
   */
  async save(
    entries: SceneryEntry[],
    preserveOrder = true,
    overrides: Record<string, SceneryPriority> = {}
  ): Promise<Result<{ backupPath: string }, SceneryError>> {
    // Create backup first
    const backupResult = backupSceneryPacksIni(this.iniPath, this.backupDir);
    if (!backupResult.ok) {
      return backupResult;
    }

    // Sort entries unless preserveOrder is true
    const toWrite = preserveOrder ? entries : this.sort(entries, overrides);

    const writeResult = writeSceneryPacksIni(this.iniPath, toWrite);
    if (!writeResult.ok) {
      return writeResult;
    }

    return ok({ backupPath: backupResult.value });
  }

  /**
   * Toggle enabled/disabled for a single entry.
   */
  async toggle(folderName: string): Promise<Result<SceneryEntry, SceneryError>> {
    return this.locked(() => this.toggleNow(folderName));
  }

  /**
   * Switch several packs on or off in one write and one backup, for a group or
   * a selection. Names that are not in the list are reported, nothing else changes.
   */
  async setEnabled(
    folderNames: string[],
    enabled: boolean
  ): Promise<Result<SceneryEntry[], SceneryError>> {
    return this.locked(async () => {
      const analyzeResult = await this.analyze({ classify: false });
      if (!analyzeResult.ok) return analyzeResult;
      const entries = analyzeResult.value;
      const wanted = new Set(folderNames);
      const changed: SceneryEntry[] = [];
      for (const entry of entries) {
        if (!wanted.has(entry.folderName)) continue;
        wanted.delete(entry.folderName);
        if (entry.enabled !== enabled) {
          entry.enabled = enabled;
          changed.push(entry);
        }
      }
      const [missing] = wanted;
      if (missing !== undefined) return err({ code: 'FOLDER_NOT_FOUND', folderName: missing });
      if (changed.length === 0) return ok(changed);
      const saveResult = await this.save(entries);
      if (!saveResult.ok) return saveResult;
      return ok(changed);
    });
  }

  private async toggleNow(folderName: string): Promise<Result<SceneryEntry, SceneryError>> {
    const analyzeResult = await this.analyze({ classify: false });
    if (!analyzeResult.ok) {
      return analyzeResult;
    }

    const entries = analyzeResult.value;
    const entry = entries.find((e) => e.folderName === folderName);

    if (!entry) {
      return err({ code: 'FOLDER_NOT_FOUND', folderName });
    }

    // Toggle
    entry.enabled = !entry.enabled;

    // Save
    const saveResult = await this.save(entries);
    if (!saveResult.ok) {
      return saveResult;
    }

    return ok(entry);
  }

  /**
   * Delete a scenery folder from disk and remove from INI.
   * Symlinks are unlinked (target untouched), real folders are removed recursively.
   * Returns whether the path was a symlink.
   */
  async deleteScenery(folderName: string): Promise<Result<{ wasSymlink: boolean }, SceneryError>> {
    return this.locked(() => this.deleteSceneryNow(folderName));
  }

  private async deleteSceneryNow(
    folderName: string
  ): Promise<Result<{ wasSymlink: boolean }, SceneryError>> {
    const analyzeResult = await this.analyze({ classify: false });
    if (!analyzeResult.ok) {
      return analyzeResult;
    }

    const entries = analyzeResult.value;
    const entry = entries.find((e) => e.folderName === folderName);

    if (!entry && folderName !== GLOBAL_AIRPORTS_MARKER) {
      // Removed outside the app since the list was read: the delete's work is done,
      // only the pack's line is left to drop (analyze already left it out).
      const gone = await fs.promises.lstat(path.join(this.customSceneryPath, folderName)).then(
        () => false,
        () => true
      );
      if (gone) {
        const saved = await this.save(entries);
        if (!saved.ok) return saved;
        return ok({ wasSymlink: false });
      }
    }
    if (!entry || entry.isGlobalAirports) {
      return err({ code: 'FOLDER_NOT_FOUND', folderName });
    }

    let wasSymlink: boolean;
    try {
      wasSymlink = (await fs.promises.lstat(entry.fullPath)).isSymbolicLink();
      if (wasSymlink) {
        await fs.promises.unlink(entry.fullPath);
      } else {
        await fs.promises.rm(entry.fullPath, REMOVE_TREE);
      }
    } catch (e) {
      return err(
        fileInUseError(e) ?? {
          code: 'DELETE_FAILED',
          path: entry.fullPath,
          reason: errorMessage(e),
        }
      );
    }

    // The folder is gone; a failed write of the list is its own failure, not a silent success.
    const saved = await this.save(entries.filter((e) => e.folderName !== folderName));
    if (!saved.ok) return saved;
    return ok({ wasSymlink });
  }

  /**
   * Move entry up or down within its priority tier.
   */
  async move(
    folderName: string,
    direction: 'up' | 'down'
  ): Promise<Result<SceneryEntry[], SceneryError>> {
    return this.locked(() => this.moveNow(folderName, direction));
  }

  private async moveNow(
    folderName: string,
    direction: 'up' | 'down'
  ): Promise<Result<SceneryEntry[], SceneryError>> {
    const analyzeResult = await this.analyze();
    if (!analyzeResult.ok) {
      return analyzeResult;
    }

    const entries = analyzeResult.value;
    const index = entries.findIndex((e) => e.folderName === folderName);

    if (index === -1) {
      return err({ code: 'FOLDER_NOT_FOUND', folderName });
    }

    const entry = entries[index];
    if (!entry) {
      return err({ code: 'FOLDER_NOT_FOUND', folderName });
    }

    const targetIndex = direction === 'up' ? index - 1 : index + 1;

    // Check bounds and same priority tier
    if (targetIndex < 0 || targetIndex >= entries.length) {
      return ok(entries); // No change
    }

    const targetEntry = entries[targetIndex];
    if (!targetEntry || targetEntry.priority !== entry.priority) {
      return ok(entries); // Can't move across tiers
    }

    // Swap
    entries[index] = targetEntry;
    entries[targetIndex] = entry;

    // Update original indices to reflect new order
    targetEntry.originalIndex = index;
    entry.originalIndex = targetIndex;

    // Save
    const saveResult = await this.save(entries);
    if (!saveResult.ok) {
      return saveResult;
    }

    return ok(entries);
  }

  /**
   * Create manual backup.
   */
  async backup(): Promise<Result<string, SceneryError>> {
    return backupSceneryPacksIni(this.iniPath, this.backupDir);
  }

  /**
   * List available backups.
   */
  async listBackups(): Promise<{ path: string; timestamp: Date }[]> {
    if (!fs.existsSync(this.backupDir)) {
      return [];
    }

    try {
      const files = fs.readdirSync(this.backupDir);
      const backups: { path: string; timestamp: Date }[] = [];

      for (const f of files) {
        if (!f.startsWith('scenery_packs_') || !f.endsWith('.ini')) {
          continue;
        }
        try {
          const fullPath = path.join(this.backupDir, f);
          const stat = fs.statSync(fullPath);
          backups.push({ path: fullPath, timestamp: stat.mtime });
        } catch {
          // Skip files we can't stat
        }
      }

      return backups.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    } catch {
      return [];
    }
  }

  /**
   * Restore from backup.
   * Only allows restoring files from the backup directory.
   */
  async restore(backupPath: string): Promise<Result<void, SceneryError>> {
    // Security: Ensure backupPath is within our backup directory
    const normalizedBackupPath = path.resolve(backupPath);
    const normalizedBackupDir = path.resolve(this.backupDir);

    if (!normalizedBackupPath.startsWith(normalizedBackupDir + path.sep)) {
      return err({ code: 'WRITE_FAILED', path: backupPath, reason: 'Invalid backup path' });
    }

    if (!fs.existsSync(backupPath)) {
      return err({ code: 'INI_NOT_FOUND', path: backupPath });
    }

    try {
      fs.copyFileSync(backupPath, this.iniPath);
      return ok(undefined);
    } catch (e) {
      const message = errorMessage(e);
      return err({ code: 'WRITE_FAILED', path: this.iniPath, reason: message });
    }
  }
}
