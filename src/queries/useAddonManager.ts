// src/queries/useAddonManager.ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import type {
  AircraftInfo,
  LiveryInfo,
  LuaScriptInfo,
  PluginInfo,
  SceneryEntry,
  SceneryError,
} from '@/lib/addonManager/core/types';
import {
  type BrowserError,
  type SceneryError as SceneryErrorT,
  browserErrorText,
  sceneryErrorText,
} from '@/lib/addonManager/core/types';
import { type InstallerError, getInstallerErrorMessage } from '@/lib/addonManager/installer/types';
import { launchKeys } from './useLaunchQuery';

// Query keys
export const addonKeys = {
  all: ['addon'] as const,
  scenery: ['addon', 'scenery'] as const,
  sceneryList: ['addon', 'scenery', 'list'] as const,
  sceneryBackups: ['addon', 'scenery', 'backups'] as const,
  aircraft: ['addon', 'aircraft'] as const,
  aircraftIcon: (iconPath: string) => ['addon', 'aircraftIcon', iconPath] as const,
  plugins: ['addon', 'plugins'] as const,
  liveries: (aircraftFolder: string) => ['addon', 'liveries', aircraftFolder] as const,
  luaScripts: ['addon', 'luaScripts'] as const,
};

/**
 * Fetch and classify all scenery entries.
 */
export function useSceneryList(enabled = true) {
  return useQuery({
    queryKey: addonKeys.sceneryList,
    queryFn: async (): Promise<SceneryEntry[]> => {
      const result = await window.addonManagerAPI.scenery.analyze();
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    enabled,
    staleTime: 0,
    // Packs get added and removed in Explorer or Finder while the list is open;
    // coming back to the window reads the folder again.
    refetchOnWindowFocus: true,
    // A missing scenery_packs.ini or an unreadable folder is the same on every try;
    // retrying only files the failure several times.
    retry: false,
  });
}

/**
 * Auto-sort scenery entries by priority, with the user's own tiers for some packs.
 */
export function useScenerySort() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (overrides: Record<string, number> = {}) => {
      const result = await window.addonManagerAPI.scenery.sort(overrides);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

/**
 * Switch several packs on or off in one write.
 */
export function useScenerySetEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ folderNames, enabled }: { folderNames: string[]; enabled: boolean }) => {
      const result = await window.addonManagerAPI.scenery.setEnabled(folderNames, enabled);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

/**
 * Save custom scenery order.
 */
export function useScenarySaveOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (folderNames: string[]) => {
      const result = await window.addonManagerAPI.scenery.saveOrder(folderNames);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

/**
 * Toggle scenery entry enabled/disabled.
 */
export function useSceneryToggle() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.scenery.toggle(folderName);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    // Optimistic: flip the switch immediately, roll back if the write fails.
    onMutate: async (folderName) => {
      await queryClient.cancelQueries({ queryKey: addonKeys.sceneryList });
      const previous = queryClient.getQueryData<SceneryEntry[]>(addonKeys.sceneryList);
      queryClient.setQueryData<SceneryEntry[]>(addonKeys.sceneryList, (list) =>
        list?.map((e) => (e.folderName === folderName ? { ...e, enabled: !e.enabled } : e))
      );
      return { previous };
    },
    onError: (_err, _folderName, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(addonKeys.sceneryList, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

export function useSceneryDelete() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.scenery.deleteScenery(folderName);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    // A failed delete can mean the list no longer matches the disk: read it again.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

/**
 * Move scenery entry up or down within its tier.
 */
export function useSceneryMove() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      folderName,
      direction,
    }: {
      folderName: string;
      direction: 'up' | 'down';
    }) => {
      const result = await window.addonManagerAPI.scenery.move(folderName, direction);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
    },
  });
}

/**
 * Create manual backup.
 */
export function useSceneryBackup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const result = await window.addonManagerAPI.scenery.backup();
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryBackups });
    },
  });
}

/**
 * List available backups.
 */
export function useSceneryBackups(enabled = true) {
  return useQuery({
    queryKey: addonKeys.sceneryBackups,
    queryFn: () => window.addonManagerAPI.scenery.listBackups(),
    enabled,
  });
}

/**
 * Restore from backup.
 */
export function useSceneryRestore() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (backupPath: string) => {
      const result = await window.addonManagerAPI.scenery.restore(backupPath);
      if (!result.ok) {
        throw sceneryError(result.error as SceneryError);
      }
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryBackups });
    },
  });
}

// ===== AIRCRAFT =====

export function useAircraftList(enabled = true) {
  return useQuery({
    queryKey: addonKeys.aircraft,
    queryFn: async (): Promise<AircraftInfo[]> => {
      const result = await window.addonManagerAPI.browser.scanAircraft();
      if (!result.ok) {
        throw browserError(result.error);
      }
      return result.value;
    },
    enabled,
    staleTime: 0,
  });
}

export function useAircraftToggle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.toggleAircraft(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onMutate: async (folderName) => {
      await queryClient.cancelQueries({ queryKey: addonKeys.aircraft });
      const previous = queryClient.getQueryData<AircraftInfo[]>(addonKeys.aircraft);
      queryClient.setQueryData<AircraftInfo[]>(addonKeys.aircraft, (list) =>
        list?.map((a) => (a.folderName === folderName ? { ...a, enabled: !a.enabled } : a))
      );
      return { previous };
    },
    onError: (_err, _folderName, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(addonKeys.aircraft, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: addonKeys.aircraft });
      void queryClient.invalidateQueries({ queryKey: launchKeys.aircraftList });
    },
  });
}

export function useAircraftDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.deleteAircraft(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.aircraft });
      queryClient.invalidateQueries({ queryKey: launchKeys.aircraftList });
    },
  });
}

export function useAircraftLock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.lockAircraft(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addonKeys.aircraft }),
  });
}

export function useAircraftIcon(iconPath: string | undefined) {
  return useQuery({
    queryKey: addonKeys.aircraftIcon(iconPath ?? ''),
    queryFn: async (): Promise<string | null> => {
      if (!iconPath) return null;
      return window.addonManagerAPI.browser.getAircraftIcon(iconPath);
    },
    enabled: !!iconPath,
    staleTime: Infinity, // Icons don't change
    gcTime: 1000 * 60 * 30, // Keep in cache 30 minutes
  });
}

// ===== PLUGINS =====

export function usePluginList(enabled = true) {
  return useQuery({
    queryKey: addonKeys.plugins,
    queryFn: async (): Promise<PluginInfo[]> => {
      const result = await window.addonManagerAPI.browser.scanPlugins();
      if (!result.ok) {
        throw browserError(result.error);
      }
      return result.value;
    },
    enabled,
    staleTime: 0,
  });
}

export function usePluginToggle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.togglePlugin(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onMutate: async (folderName) => {
      await queryClient.cancelQueries({ queryKey: addonKeys.plugins });
      const previous = queryClient.getQueryData<PluginInfo[]>(addonKeys.plugins);
      queryClient.setQueryData<PluginInfo[]>(addonKeys.plugins, (list) =>
        list?.map((p) => (p.folderName === folderName ? { ...p, enabled: !p.enabled } : p))
      );
      return { previous };
    },
    onError: (_err, _folderName, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(addonKeys.plugins, ctx.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: addonKeys.plugins });
    },
  });
}

export function usePluginDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.deletePlugin(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addonKeys.plugins }),
  });
}

export function usePluginLock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (folderName: string) => {
      const result = await window.addonManagerAPI.browser.lockPlugin(folderName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: addonKeys.plugins }),
  });
}

// ===== LIVERIES =====

export function useLiveryList(aircraftFolder: string, enabled = true) {
  return useQuery({
    queryKey: addonKeys.liveries(aircraftFolder),
    queryFn: async (): Promise<LiveryInfo[]> => {
      const result = await window.addonManagerAPI.browser.scanLiveries(aircraftFolder);
      if (!result.ok) {
        throw browserError(result.error);
      }
      return result.value;
    },
    enabled: enabled && !!aircraftFolder,
    staleTime: 0,
  });
}

export function useLiveryDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      aircraftFolder,
      liveryFolder,
    }: {
      aircraftFolder: string;
      liveryFolder: string;
    }) => {
      const result = await window.addonManagerAPI.browser.deleteLivery(
        aircraftFolder,
        liveryFolder
      );
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: (_, { aircraftFolder }) => {
      queryClient.invalidateQueries({ queryKey: addonKeys.liveries(aircraftFolder) });
      queryClient.invalidateQueries({ queryKey: addonKeys.aircraft });
      queryClient.invalidateQueries({ queryKey: launchKeys.aircraftList });
    },
  });
}

// ===== LUA SCRIPTS =====

export function useLuaScriptList(enabled = true) {
  return useQuery({
    queryKey: addonKeys.luaScripts,
    queryFn: async (): Promise<LuaScriptInfo[]> => {
      const result = await window.addonManagerAPI.browser.scanLuaScripts();
      if (!result.ok) {
        throw browserError(result.error);
      }
      return result.value;
    },
    enabled,
    staleTime: 0,
  });
}

export function useLuaScriptToggle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (fileName: string) => {
      const result = await window.addonManagerAPI.browser.toggleLuaScript(fileName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.luaScripts });
      queryClient.invalidateQueries({ queryKey: addonKeys.plugins });
    },
  });
}

export function useLuaScriptDelete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (fileName: string) => {
      const result = await window.addonManagerAPI.browser.deleteLuaScript(fileName);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: addonKeys.luaScripts });
      queryClient.invalidateQueries({ queryKey: addonKeys.plugins });
    },
  });
}

// ===== UPDATE CHECKS =====

export function useAircraftCheckUpdates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (aircraft: AircraftInfo[]) => {
      const result = await window.addonManagerAPI.browser.checkAircraftUpdates(aircraft);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: (data) => {
      // Use setQueryData to preserve update results instead of refetching
      queryClient.setQueryData(addonKeys.aircraft, data);
    },
  });
}

export function usePluginCheckUpdates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (plugins: PluginInfo[]) => {
      const result = await window.addonManagerAPI.browser.checkPluginUpdates(plugins);
      if (!result.ok) throw browserError(result.error);
      return result.value;
    },
    onSuccess: (data) => {
      // Use setQueryData to preserve update results instead of refetching
      queryClient.setQueryData(addonKeys.plugins, data);
    },
  });
}

/**
 * An add-on action X-Plane's folder refused, with the code kept. The main process has
 * already filed the failure to Sentry with the add-on's details, so the renderer's
 * Sentry ignores this class by name; callers show `message` and move on.
 */
export class AddonActionError extends Error {
  constructor(
    readonly action: 'browser' | 'scenery',
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'AddonActionError';
  }
}

function browserError(error: BrowserError): AddonActionError {
  const { key, params } = browserErrorText(error);
  return new AddonActionError('browser', error.code, i18n.t(key, params));
}

function sceneryError(error: SceneryErrorT): AddonActionError {
  const { key, params } = sceneryErrorText(error);
  return new AddonActionError('scenery', error.code, i18n.t(key, params));
}

// ===== INSTALLER =====

/** An installer failure that keeps its code, for the message shown and for usage stats. */
export class InstallerRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** A folder was dropped where an archive is expected. */
    readonly folder = false,
    /** What the translated message names: the missing volume, the file. */
    readonly details: Record<string, string | number> = {}
  ) {
    super(message);
    this.name = 'InstallerRequestError';
  }
}

function installerError(error: InstallerError): InstallerRequestError {
  const details: Record<string, string | number> = {};
  if ('missing' in error) details.missing = error.missing;
  if ('path' in error) {
    details.path = error.path;
    details.name = error.path.split(/[/\\]/).pop() ?? error.path;
  }
  return new InstallerRequestError(
    error.code,
    getInstallerErrorMessage(error),
    error.code === 'NOT_ARCHIVE' && error.folder,
    details
  );
}

export interface InstallerAnalyzeRequest {
  filePaths: string[];
  /** Passwords typed for encrypted archives, keyed by path; kept in memory only. */
  passwords?: Record<string, string>;
}

export function useInstallerAnalyze() {
  return useMutation({
    mutationFn: async ({ filePaths, passwords }: InstallerAnalyzeRequest) => {
      const result = await window.addonManagerAPI.installer.analyze(filePaths, passwords);
      if (!result.ok) {
        throw installerError(result.error);
      }
      return result.value;
    },
  });
}

/** Resolve where each detected add-on goes and what it would replace. */
export function useInstallerPrepare() {
  return useMutation({
    mutationFn: async (items: import('@/lib/addonManager/installer/types').DetectedItem[]) => {
      const result = await window.addonManagerAPI.installer.prepareInstall(items);
      if (!result.ok) {
        throw installerError(result.error);
      }
      return result.value;
    },
  });
}

export function useInstallerInstall() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (tasks: import('@/lib/addonManager/installer/types').InstallTask[]) => {
      const installResult = await window.addonManagerAPI.installer.install(tasks);
      if (!installResult.ok) {
        throw installerError(installResult.error);
      }

      return installResult.value;
    },
    onSuccess: () => {
      // Invalidate relevant queries to refresh lists
      queryClient.invalidateQueries({ queryKey: addonKeys.aircraft });
      queryClient.invalidateQueries({ queryKey: addonKeys.plugins });
      queryClient.invalidateQueries({ queryKey: addonKeys.sceneryList });
      queryClient.invalidateQueries({ queryKey: addonKeys.luaScripts });
    },
  });
}
