import type { AddonManagerTab } from '@/lib/nativeShell/appUrl';

/** What the add-on manager can be opened straight onto, from outside it (the quick search). */
export const ADDON_MANAGER_ACTIONS = [
  'flightScenery',
  'orderSuggestions',
  'libraryNames',
  'profiles',
  'liverySearch',
] as const;
export type AddonManagerAction = (typeof ADDON_MANAGER_ACTIONS)[number];

/** The tab each one lives on; null for the sidebar, which every tab shows. */
export const ADDON_ACTION_TAB: Record<AddonManagerAction, AddonManagerTab | null> = {
  flightScenery: 'scenery',
  orderSuggestions: 'scenery',
  libraryNames: 'scenery',
  profiles: null,
  liverySearch: 'installed',
};
