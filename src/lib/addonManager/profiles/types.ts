/**
 * Profiles: named setups of what is switched on in X-Plane (scenery, plugins, Lua scripts,
 * aircraft) and which preferences it starts with, so one click prepares the sim for a kind
 * of flight. Shared by the main process and the window.
 */

export type ProfileModule = 'scenery' | 'plugins' | 'scripts' | 'aircraft';
export const PROFILE_MODULES: readonly ProfileModule[] = [
  'scenery',
  'plugins',
  'scripts',
  'aircraft',
];

/**
 * What is switched off, per kind of add-on. Only the off list is kept: an add-on installed
 * after the setup was saved is then on, which is what a pilot who just installed it expects.
 * `null` leaves that kind of add-on as it is.
 */
export interface AddonSetup {
  /** Scenery pack folder names, `*GLOBAL_AIRPORTS*` included when it is off. */
  scenery: string[] | null;
  /** Folder names in `Resources/plugins`. */
  plugins: string[] | null;
  /** Script names without extension, `Folder/name` for one in a folder of its own. */
  scripts: string[] | null;
  /** Aircraft folders relative to `Aircraft`. */
  aircraft: string[] | null;
}

export interface AddonProfile extends AddonSetup {
  id: string;
  name: string;
  /** Epoch milliseconds of the last save. */
  updatedAt: number;
  /** The preferences set applied with the profile, or null to leave preferences alone. */
  preferenceSetId: string | null;
}

/** What the window sends to save the setup in force as a new profile. */
export interface ProfileCreateInput {
  name: string;
  /** The kinds of add-on the profile covers; the others are left alone when it is applied. */
  modules: ProfileModule[];
  preferenceSetId: string | null;
}

/** A stored copy of X-Plane's `Output/preferences` folder. */
export interface PreferenceSet {
  id: string;
  name: string;
  /** Epoch milliseconds the copy was taken. */
  createdAt: number;
  fileCount: number;
}

export interface ProfilesState {
  profiles: AddonProfile[];
  preferenceSets: PreferenceSet[];
  /** A setup from before the last profile was applied is kept, and can be put back. */
  hasPrevious: boolean;
  /** The profile applied last; null after a one-off setup or with none applied yet. */
  activeProfileId: string | null;
}

export interface ApplyOutcome {
  /** Add-ons switched, per kind. */
  changed: Record<ProfileModule, number>;
  /** Add-ons left alone because the pilot locked them. */
  locked: string[];
  /** Add-ons that could not be switched (a file X-Plane holds open, a read-only folder). */
  failed: string[];
  /**
   * `applied`: the preferences set was copied in. `none`: the setup names no set.
   * `sim_running`: X-Plane is running and would write its own back on quit, so nothing was
   * copied. `missing`: the set is gone from disk.
   */
  preferences: 'applied' | 'none' | 'sim_running' | 'missing';
  /** X-Plane was running: scenery and plugins take effect at its next start. */
  simRunning: boolean;
}

export type ProfileError =
  | { code: 'NOT_FOUND' }
  | { code: 'INVALID_INPUT'; field: string }
  | { code: 'WRITE_FAILED'; reason: string }
  | { code: 'SIM_RUNNING' }
  | { code: 'NO_PREFERENCES' }
  | { code: 'NOTHING_TO_RESTORE' }
  | { code: 'SCENERY_FAILED'; reason: string };

/** The longest name a profile or a preferences set may have. */
export const PROFILE_NAME_MAX = 60;

/** One line that says what a setup switches off, for a profile row: counts per kind. */
export function setupCounts(setup: AddonSetup): Partial<Record<ProfileModule, number>> {
  const counts: Partial<Record<ProfileModule, number>> = {};
  for (const module of PROFILE_MODULES) {
    const off = setup[module];
    if (off !== null) counts[module] = off.length;
  }
  return counts;
}
