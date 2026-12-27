/**
 * Where profiles are kept: one JSON file in the app's data folder, with a section per
 * X-Plane folder, since a second install has its own add-ons. Main process only.
 */
import * as fs from 'fs';
import * as path from 'path';
import { isRecord } from '@/lib/utils/typeGuards';
import {
  type AddonProfile,
  type AddonSetup,
  PROFILE_MODULES,
  type PreferenceSet,
  type ProfileModule,
} from './types';

const PROFILES_FILE = 'addon_profiles.json';

export interface InstallProfiles {
  profiles: AddonProfile[];
  preferenceSets: PreferenceSet[];
  /** The setup in force before the last profile was applied, until it is put back. */
  previous: AddonSetup | null;
  /** The profile applied last, until another setup replaces it. */
  activeId: string | null;
}

const EMPTY: InstallProfiles = { profiles: [], preferenceSets: [], previous: null, activeId: null };

function names(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}

/** A setup read back from disk: anything that is not a list of names leaves its kind alone. */
export function parseSetup(value: unknown): AddonSetup | null {
  if (!isRecord(value)) return null;
  const setup: AddonSetup = { scenery: null, plugins: null, scripts: null, aircraft: null };
  for (const module of PROFILE_MODULES) setup[module] = names(value[module]);
  return setup;
}

function parseProfile(value: unknown): AddonProfile | null {
  const setup = parseSetup(value);
  if (!setup || !isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return null;
  return {
    ...setup,
    id: value.id,
    name: value.name,
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    preferenceSetId: typeof value.preferenceSetId === 'string' ? value.preferenceSetId : null,
  };
}

function parsePreferenceSet(value: unknown): PreferenceSet | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return null;
  return {
    id: value.id,
    name: value.name,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
    fileCount: typeof value.fileCount === 'number' ? value.fileCount : 0,
  };
}

function parseInstall(value: unknown): InstallProfiles {
  if (!isRecord(value)) return { ...EMPTY };
  const list = <T>(raw: unknown, parse: (item: unknown) => T | null): T[] =>
    Array.isArray(raw) ? raw.map(parse).filter((item): item is T => item !== null) : [];
  return {
    profiles: list(value.profiles, parseProfile),
    preferenceSets: list(value.preferenceSets, parsePreferenceSet),
    previous: parseSetup(value.previous),
    activeId: typeof value.activeId === 'string' ? value.activeId : null,
  };
}

/**
 * The profiles with one add-on's name changed wherever a profile, or the setup kept from
 * before, lists it as off: a renamed folder stays off in the profiles that had it off.
 */
export function renameInProfiles(
  current: InstallProfiles,
  module: ProfileModule,
  from: string,
  to: string
): InstallProfiles {
  const rename = <T extends AddonSetup>(setup: T): T => {
    const list = setup[module];
    if (!list?.includes(from)) return setup;
    return { ...setup, [module]: list.map((name) => (name === from ? to : name)) };
  };
  return {
    ...current,
    profiles: current.profiles.map(rename),
    previous: current.previous ? rename(current.previous) : null,
  };
}

export class ProfileStore {
  private readonly filePath: string;

  constructor(
    appDataPath: string,
    private readonly xplanePath: string
  ) {
    this.filePath = path.join(appDataPath, PROFILES_FILE);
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

  /** This install's profiles; empty when none were saved. */
  read(): InstallProfiles {
    return parseInstall(this.readFile()[this.xplanePath]);
  }

  /**
   * Change this install's profiles and write the file. Written beside the file and renamed
   * over it, so a crash mid-write leaves the old file whole. Throws when the disk refuses.
   */
  update(change: (current: InstallProfiles) => InstallProfiles): InstallProfiles {
    const all = this.readFile();
    const next = change(parseInstall(all[this.xplanePath]));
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
