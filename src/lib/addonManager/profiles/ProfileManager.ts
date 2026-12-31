/**
 * Saves the current add-on setup as a profile and applies one back. Applying only switches
 * what differs, skips what the pilot locked and reports what it could not switch, so a
 * profile never fails as a whole because one plugin file is held open. Main process only.
 */
import { errorMessage } from '@/lib/utils/errors';
import { uuid } from '@/lib/utils/uuid';
import { isXPlaneProcessRunning } from '@/lib/xplaneServices/client/processCheck';
import { BrowserManager } from '../browser';
import { scriptProfileKey } from '../browser/scanners/luaScriptScanner';
import { type Result, err, getSceneryErrorMessage, ok } from '../core/types';
import { SceneryManager } from '../scenery/SceneryManager';
import {
  applyPreferenceSet,
  preferenceSetExists,
  removePreferenceSet,
  storePreferenceSet,
} from './preferences';
import { ProfileStore } from './store';
import {
  type AddonProfile,
  type AddonSetup,
  type ApplyOutcome,
  PROFILE_MODULES,
  PROFILE_NAME_MAX,
  type PreferenceSet,
  type ProfileError,
  type ProfileModule,
  type ProfilesState,
} from './types';

export interface ProfileManagerDeps {
  isSimRunning: () => Promise<boolean>;
  now: () => number;
}

const DEFAULT_DEPS: ProfileManagerDeps = {
  isSimRunning: isXPlaneProcessRunning,
  now: () => Date.now(),
};

/** What to apply: a saved profile by id, or a setup built for the occasion (one flight). */
export type ApplyTarget = string | AddonSetup;

function cleanName(name: string): string {
  return name.trim().slice(0, PROFILE_NAME_MAX);
}

export class ProfileManager {
  private readonly store: ProfileStore;
  private readonly scenery: SceneryManager;
  private readonly browser: BrowserManager;

  constructor(
    private readonly xplanePath: string,
    private readonly appDataPath: string,
    private readonly deps: ProfileManagerDeps = DEFAULT_DEPS
  ) {
    this.store = new ProfileStore(appDataPath, xplanePath);
    this.scenery = new SceneryManager(xplanePath);
    this.browser = new BrowserManager(xplanePath, appDataPath);
  }

  state(): ProfilesState {
    const { profiles, preferenceSets, previous, activeId } = this.store.read();
    return {
      profiles,
      preferenceSets,
      hasPrevious: previous !== null,
      activeProfileId: profiles.some((profile) => profile.id === activeId) ? activeId : null,
    };
  }

  /** What is switched off right now, for the kinds asked for; the others are left `null`. */
  async capture(modules: readonly ProfileModule[]): Promise<Result<AddonSetup, ProfileError>> {
    const setup: AddonSetup = { scenery: null, plugins: null, scripts: null, aircraft: null };
    if (modules.includes('scenery')) {
      const analyzed = await this.scenery.analyze({ classify: false });
      if (!analyzed.ok) {
        return err({ code: 'SCENERY_FAILED', reason: getSceneryErrorMessage(analyzed.error) });
      }
      setup.scenery = analyzed.value.filter((e) => !e.enabled).map((e) => e.folderName);
    }
    if (modules.includes('plugins')) {
      setup.plugins = (await this.browser.scanPlugins())
        .filter((plugin) => !plugin.enabled)
        .map((plugin) => plugin.folderName);
    }
    if (modules.includes('scripts')) {
      setup.scripts = this.browser
        .scanLuaScripts()
        .filter((script) => !script.enabled)
        .map(scriptProfileKey);
    }
    if (modules.includes('aircraft')) {
      setup.aircraft = (await this.browser.scanAircraft())
        .filter((aircraft) => !aircraft.enabled)
        .map((aircraft) => aircraft.folderName);
    }
    return ok(setup);
  }

  private write<T>(change: () => T): Result<T, ProfileError> {
    try {
      return ok(change());
    } catch (e) {
      return err({ code: 'WRITE_FAILED', reason: errorMessage(e) });
    }
  }

  async create(input: {
    name: string;
    modules: readonly ProfileModule[];
    preferenceSetId: string | null;
  }): Promise<Result<AddonProfile, ProfileError>> {
    const name = cleanName(input.name);
    if (!name) return err({ code: 'INVALID_INPUT', field: 'name' });
    const setup = await this.capture(input.modules);
    if (!setup.ok) return setup;
    const profile: AddonProfile = {
      ...setup.value,
      id: uuid(),
      name,
      updatedAt: this.deps.now(),
      preferenceSetId: input.preferenceSetId,
    };
    return this.write(() => {
      // Just saved from what is in force, so it is the profile in use.
      this.store.update((current) => ({
        ...current,
        profiles: [...current.profiles, profile],
        activeId: profile.id,
      }));
      return profile;
    });
  }

  /** Rename a profile or change the preferences set it applies. */
  update(
    id: string,
    patch: { name?: string; preferenceSetId?: string | null }
  ): Result<AddonProfile, ProfileError> {
    const existing = this.store.read().profiles.find((p) => p.id === id);
    if (!existing) return err({ code: 'NOT_FOUND' });
    const name = patch.name === undefined ? existing.name : cleanName(patch.name);
    if (!name) return err({ code: 'INVALID_INPUT', field: 'name' });
    const next: AddonProfile = {
      ...existing,
      name,
      preferenceSetId:
        patch.preferenceSetId === undefined ? existing.preferenceSetId : patch.preferenceSetId,
      updatedAt: this.deps.now(),
    };
    return this.write(() => {
      this.store.update((current) => ({
        ...current,
        profiles: current.profiles.map((p) => (p.id === id ? next : p)),
      }));
      return next;
    });
  }

  /** Replace what a profile switches with the setup in force now. */
  async recapture(
    id: string,
    modules: readonly ProfileModule[]
  ): Promise<Result<AddonProfile, ProfileError>> {
    const existing = this.store.read().profiles.find((p) => p.id === id);
    if (!existing) return err({ code: 'NOT_FOUND' });
    const setup = await this.capture(modules);
    if (!setup.ok) return setup;
    const next: AddonProfile = { ...existing, ...setup.value, updatedAt: this.deps.now() };
    return this.write(() => {
      this.store.update((current) => ({
        ...current,
        profiles: current.profiles.map((p) => (p.id === id ? next : p)),
      }));
      return next;
    });
  }

  remove(id: string): Result<void, ProfileError> {
    if (!this.store.read().profiles.some((p) => p.id === id)) return err({ code: 'NOT_FOUND' });
    return this.write(() => {
      this.store.update((current) => ({
        ...current,
        profiles: current.profiles.filter((p) => p.id !== id),
      }));
    });
  }

  /**
   * Apply a profile or a one-off setup. With `remember`, the setup in force is kept first so
   * it can be put back after the flight; one already kept is not overwritten, so applying
   * twice in a row still goes back to where the pilot started.
   */
  async apply(
    target: ApplyTarget,
    options: { remember: boolean }
  ): Promise<Result<ApplyOutcome, ProfileError>> {
    let setup: AddonSetup;
    let preferenceSetId: string | null = null;
    if (typeof target === 'string') {
      const profile = this.store.read().profiles.find((p) => p.id === target);
      if (!profile) return err({ code: 'NOT_FOUND' });
      setup = profile;
      preferenceSetId = profile.preferenceSetId;
    } else {
      setup = target;
    }

    // Keep what was in force before, once per kind of add-on: a second setup applied on top
    // must not replace the pilot's own state with the first setup's.
    if (options.remember) {
      const previous = this.store.read().previous;
      const unkept = PROFILE_MODULES.filter(
        (module) => setup[module] !== null && (previous === null || previous[module] === null)
      );
      if (unkept.length > 0) {
        const before = await this.capture(unkept);
        if (!before.ok) return before;
        const merged: AddonSetup = previous
          ? { ...previous }
          : { scenery: null, plugins: null, scripts: null, aircraft: null };
        for (const module of unkept) merged[module] = before.value[module];
        const kept = this.write(() =>
          this.store.update((current) => ({ ...current, previous: merged }))
        );
        if (!kept.ok) return kept;
      }
    }

    const outcome = await this.applySetup(setup);
    if (!outcome.ok) return outcome;
    const activeId = typeof target === 'string' ? target : null;
    const noted = this.write(() => this.store.update((current) => ({ ...current, activeId })));
    if (!noted.ok) return noted;
    if (preferenceSetId !== null) {
      outcome.value.preferences = await this.applyPreferencesQuietly(
        preferenceSetId,
        outcome.value.simRunning
      );
    }
    return outcome;
  }

  /** Put back the setup kept by the last remembered apply, and forget it. */
  async restorePrevious(): Promise<Result<ApplyOutcome, ProfileError>> {
    const previous = this.store.read().previous;
    if (!previous) return err({ code: 'NOTHING_TO_RESTORE' });
    const outcome = await this.applySetup(previous);
    if (!outcome.ok) return outcome;
    const cleared = this.write(() =>
      this.store.update((current) => ({ ...current, previous: null, activeId: null }))
    );
    if (!cleared.ok) return cleared;
    return outcome;
  }

  /** Forget the kept setup without applying it: the pilot wants to stay as they are. */
  forgetPrevious(): Result<void, ProfileError> {
    return this.write(() => {
      this.store.update((current) => ({ ...current, previous: null }));
    });
  }

  private async applySetup(setup: AddonSetup): Promise<Result<ApplyOutcome, ProfileError>> {
    const outcome: ApplyOutcome = {
      changed: { scenery: 0, plugins: 0, scripts: 0, aircraft: 0 },
      locked: [],
      failed: [],
      preferences: 'none',
      simRunning: await this.deps.isSimRunning(),
    };

    if (setup.scenery !== null) {
      const result = await this.scenery.applyDisabledSet(setup.scenery);
      if (!result.ok) {
        return err({ code: 'SCENERY_FAILED', reason: getSceneryErrorMessage(result.error) });
      }
      outcome.changed.scenery = result.value;
    }

    if (setup.plugins !== null) {
      const off = new Set(setup.plugins);
      for (const plugin of await this.browser.scanPlugins()) {
        if (plugin.enabled === !off.has(plugin.folderName)) continue;
        if (plugin.locked) outcome.locked.push(plugin.displayName);
        else if (this.browser.togglePlugin(plugin.folderName).ok) outcome.changed.plugins++;
        else outcome.failed.push(plugin.displayName);
      }
    }

    if (setup.scripts !== null) {
      const off = new Set(setup.scripts);
      for (const script of this.browser.scanLuaScripts()) {
        if (script.enabled === !off.has(scriptProfileKey(script))) continue;
        if (this.browser.toggleLuaScript(script.fileName).ok) outcome.changed.scripts++;
        else outcome.failed.push(scriptProfileKey(script));
      }
    }

    if (setup.aircraft !== null) {
      const off = new Set(setup.aircraft);
      for (const aircraft of await this.browser.scanAircraft()) {
        if (aircraft.enabled === !off.has(aircraft.folderName)) continue;
        if (aircraft.locked) outcome.locked.push(aircraft.displayName);
        else if (this.browser.toggleAircraft(aircraft.folderName).ok) outcome.changed.aircraft++;
        else outcome.failed.push(aircraft.displayName);
      }
    }

    return ok(outcome);
  }

  private async applyPreferencesQuietly(
    id: string,
    simRunning: boolean
  ): Promise<ApplyOutcome['preferences']> {
    if (simRunning) return 'sim_running';
    if (!preferenceSetExists(this.appDataPath, id)) return 'missing';
    try {
      await applyPreferenceSet(this.xplanePath, this.appDataPath, id, this.deps.now());
      return 'applied';
    } catch {
      return 'missing';
    }
  }

  // ===== Preferences sets =====

  async savePreferences(name: string): Promise<Result<PreferenceSet, ProfileError>> {
    const clean = cleanName(name);
    if (!clean) return err({ code: 'INVALID_INPUT', field: 'name' });
    const id = uuid();
    let fileCount: number;
    try {
      fileCount = await storePreferenceSet(this.xplanePath, this.appDataPath, id);
    } catch (e) {
      return err({ code: 'WRITE_FAILED', reason: errorMessage(e) });
    }
    if (fileCount === 0) return err({ code: 'NO_PREFERENCES' });
    const set: PreferenceSet = { id, name: clean, createdAt: this.deps.now(), fileCount };
    return this.write(() => {
      this.store.update((current) => ({
        ...current,
        preferenceSets: [...current.preferenceSets, set],
      }));
      return set;
    });
  }

  /** Copy a set over X-Plane's preferences. Refused while X-Plane runs: it writes its own on quit. */
  async applyPreferences(id: string): Promise<Result<void, ProfileError>> {
    if (!this.store.read().preferenceSets.some((set) => set.id === id)) {
      return err({ code: 'NOT_FOUND' });
    }
    if (await this.deps.isSimRunning()) return err({ code: 'SIM_RUNNING' });
    if (!preferenceSetExists(this.appDataPath, id)) return err({ code: 'NOT_FOUND' });
    try {
      await applyPreferenceSet(this.xplanePath, this.appDataPath, id, this.deps.now());
    } catch (e) {
      return err({ code: 'WRITE_FAILED', reason: errorMessage(e) });
    }
    return ok(undefined);
  }

  /** Delete a set; profiles that used it go back to leaving preferences alone. */
  async deletePreferences(id: string): Promise<Result<void, ProfileError>> {
    if (!this.store.read().preferenceSets.some((set) => set.id === id)) {
      return err({ code: 'NOT_FOUND' });
    }
    try {
      await removePreferenceSet(this.appDataPath, id);
    } catch (e) {
      return err({ code: 'WRITE_FAILED', reason: errorMessage(e) });
    }
    return this.write(() => {
      this.store.update((current) => ({
        ...current,
        preferenceSets: current.preferenceSets.filter((set) => set.id !== id),
        profiles: current.profiles.map((profile) =>
          profile.preferenceSetId === id ? { ...profile, preferenceSetId: null } : profile
        ),
      }));
    });
  }
}
