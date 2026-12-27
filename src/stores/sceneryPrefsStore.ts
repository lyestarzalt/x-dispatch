/**
 * What the user told us about their scenery that the folders cannot say: the
 * tier a pack really belongs to when the classifier got it wrong, and the custom
 * groups they switch together. Kept per X-Plane folder, since a second install
 * has its own packs.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SceneryPriority } from '@/lib/addonManager/core/types';
import type { CustomGroup } from '@/lib/addonManager/scenery/groups';
import { isRecord } from '@/lib/utils/typeGuards';
import { uuid } from '@/lib/utils/uuid';

export interface SceneryPrefs {
  /** Folder name to the tier the user chose. */
  categoryOverrides: Record<string, SceneryPriority>;
  customGroups: CustomGroup[];
  /** Where scenery was last installed: an install location's id, or null for Custom Scenery. */
  installLocationId: string | null;
}

interface SceneryPrefsState {
  byXPlanePath: Record<string, SceneryPrefs>;
  setCategoryOverride: (
    xplanePath: string,
    folderName: string,
    tier: SceneryPriority | null
  ) => void;
  addCustomGroup: (xplanePath: string, group: Omit<CustomGroup, 'id'>) => string;
  updateCustomGroup: (
    xplanePath: string,
    id: string,
    patch: Partial<Omit<CustomGroup, 'id'>>
  ) => void;
  removeCustomGroup: (xplanePath: string, id: string) => void;
  setInstallLocation: (xplanePath: string, locationId: string | null) => void;
  /** A pack's folder was renamed: its tier and its place in groups follow it. */
  renamePack: (xplanePath: string, from: string, to: string) => void;
}

const EMPTY: SceneryPrefs = { categoryOverrides: {}, customGroups: [], installLocationId: null };

/** Brings saved scenery prefs from any earlier version up to this one, step by step. */
export function migrateSceneryPrefs(persisted: unknown, version: number): unknown {
  const state = (isRecord(persisted) ? persisted : {}) as Record<string, unknown>;

  // v1 → v2: each X-Plane folder remembers where scenery was last installed
  if (version < 2) {
    const byPath = isRecord(state.byXPlanePath) ? state.byXPlanePath : {};
    state.byXPlanePath = Object.fromEntries(
      Object.entries(byPath).map(([xplanePath, prefs]) => [
        xplanePath,
        { ...(isRecord(prefs) ? prefs : EMPTY), installLocationId: null },
      ])
    );
  }

  return state;
}

/** `prefs` with every mention of the pack `from` now naming `to`. */
export function renamePackInPrefs(prefs: SceneryPrefs, from: string, to: string): SceneryPrefs {
  const categoryOverrides = { ...prefs.categoryOverrides };
  const tier = categoryOverrides[from];
  if (tier !== undefined) {
    delete categoryOverrides[from];
    categoryOverrides[to] = tier;
  }
  return {
    ...prefs,
    categoryOverrides,
    customGroups: prefs.customGroups.map((group) =>
      group.members.includes(from)
        ? { ...group, members: group.members.map((name) => (name === from ? to : name)) }
        : group
    ),
  };
}

/** The prefs for one X-Plane folder, never undefined. */
export function sceneryPrefsFor(state: SceneryPrefsState, xplanePath: string | null): SceneryPrefs {
  return (xplanePath && state.byXPlanePath[xplanePath]) || EMPTY;
}

export const useSceneryPrefsStore = create<SceneryPrefsState>()(
  persist(
    (set) => {
      const update = (xplanePath: string, fn: (prefs: SceneryPrefs) => SceneryPrefs) =>
        set((s) => ({
          byXPlanePath: {
            ...s.byXPlanePath,
            [xplanePath]: fn(s.byXPlanePath[xplanePath] ?? EMPTY),
          },
        }));
      return {
        byXPlanePath: {},
        setCategoryOverride: (xplanePath, folderName, tier) =>
          update(xplanePath, (prefs) => {
            const categoryOverrides = { ...prefs.categoryOverrides };
            if (tier === null) delete categoryOverrides[folderName];
            else categoryOverrides[folderName] = tier;
            return { ...prefs, categoryOverrides };
          }),
        addCustomGroup: (xplanePath, group) => {
          const id = uuid();
          update(xplanePath, (prefs) => ({
            ...prefs,
            customGroups: [...prefs.customGroups, { id, ...group }],
          }));
          return id;
        },
        updateCustomGroup: (xplanePath, id, patch) =>
          update(xplanePath, (prefs) => ({
            ...prefs,
            customGroups: prefs.customGroups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
          })),
        removeCustomGroup: (xplanePath, id) =>
          update(xplanePath, (prefs) => ({
            ...prefs,
            customGroups: prefs.customGroups.filter((g) => g.id !== id),
          })),
        setInstallLocation: (xplanePath, locationId) =>
          update(xplanePath, (prefs) => ({ ...prefs, installLocationId: locationId })),
        renamePack: (xplanePath, from, to) =>
          update(xplanePath, (prefs) => renamePackInPrefs(prefs, from, to)),
      };
    },
    {
      name: 'scenery-prefs-store',
      version: 2,
      migrate: (persisted, version) => migrateSceneryPrefs(persisted, version) as SceneryPrefsState,
    }
  )
);
