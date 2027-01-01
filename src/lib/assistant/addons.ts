/**
 * What an assistant is told about the pilot's add-ons: names and whether each is on, never
 * a path on disk.
 */
import {
  type AircraftInfo,
  type PluginInfo,
  type SceneryEntry,
  SceneryPriority,
} from '@/lib/addonManager/core/types';
import type { AddonProfile, ApplyOutcome, ProfilesState } from '@/lib/addonManager/profiles/types';
import type { AirportSceneryWarning } from '@/lib/addonManager/scenery/airportCheck';
import { prepareDocuments, searchDocuments } from '@/lib/search/textSearch';

export const ADDON_KINDS = ['scenery', 'aircraft', 'plugins'] as const;
export type AddonKind = (typeof ADDON_KINDS)[number];

/** Add-ons one answer lists unless the assistant asks for more. */
export const ADDON_LIST_DEFAULT = 40;

export interface AddonRow {
  name: string;
  enabled: boolean;
  [detail: string]: unknown;
}

const SCENERY_KIND: Record<SceneryPriority, string> = {
  [SceneryPriority.FixedHighPriority]: 'library',
  [SceneryPriority.Airport]: 'airport',
  [SceneryPriority.DefaultAirport]: 'default airports',
  [SceneryPriority.Library]: 'library',
  [SceneryPriority.Other]: 'other',
  [SceneryPriority.Overlay]: 'overlay',
  [SceneryPriority.AirportMesh]: 'airport mesh',
  [SceneryPriority.Mesh]: 'mesh',
  [SceneryPriority.Unrecognized]: 'unrecognized',
};

/** Scenery in the order X-Plane loads it, first wins. */
export function sceneryRows(entries: SceneryEntry[]): AddonRow[] {
  return entries.map((entry) => ({
    name: entry.folderName,
    enabled: entry.enabled,
    kind: SCENERY_KIND[entry.priority],
    ...(entry.missingLibraries?.length && { missing_libraries: entry.missingLibraries }),
  }));
}

export function aircraftRows(list: AircraftInfo[]): AddonRow[] {
  return list.map((aircraft) => ({
    name: aircraft.displayName,
    enabled: aircraft.enabled,
    liveries: aircraft.liveryCount,
    ...(aircraft.version && { version: aircraft.version }),
    ...(aircraft.hasUpdate && { update_available: aircraft.latestVersion ?? true }),
  }));
}

export function pluginRows(list: PluginInfo[]): AddonRow[] {
  return list.map((plugin) => ({
    name: plugin.displayName,
    enabled: plugin.enabled,
    ...(plugin.version && { version: plugin.version }),
    ...(plugin.hasUpdate && { update_available: plugin.latestVersion ?? true }),
    ...(plugin.missingForSystem && { not_made_for_this_system: true }),
  }));
}

/** The rows that match, counted in full and listed up to the limit. */
export function addonAnswer(
  kind: AddonKind,
  rows: AddonRow[],
  opts: { search?: string; state?: 'enabled' | 'disabled'; limit?: number }
) {
  const found = opts.search
    ? searchDocuments(
        prepareDocuments(
          rows.map((row) => ({ item: row, fields: [{ text: row.name, weight: 1 }] }))
        ),
        opts.search,
        rows.length
      )
    : rows;
  const matching = found.filter((row) => !opts.state || row.enabled === (opts.state === 'enabled'));
  const shown = matching.slice(0, opts.limit ?? ADDON_LIST_DEFAULT);
  return {
    kind,
    installed: rows.length,
    enabled: rows.filter((row) => row.enabled).length,
    matching: matching.length,
    ...(shown.length < matching.length && { not_shown: matching.length - shown.length }),
    addons: shown,
  };
}

/** One airport's scenery warnings in plain English, with what to do about each. */
export function sceneryWarningAnswer(icao: string, warnings: AirportSceneryWarning[]) {
  return {
    airport: icao,
    problems: warnings.map((warning) => {
      switch (warning.kind) {
        case 'ALL_OFF':
          return {
            problem:
              'Every scenery pack made for this airport is switched off, so X-Plane shows its own airport.',
            packs: warning.packs,
          };
        case 'MISSING_LIBRARIES':
          return {
            problem:
              'The pack X-Plane uses for this airport needs libraries that are not installed, so objects will be missing.',
            pack: warning.pack,
            libraries: warning.libraries,
          };
        case 'OVERRIDDEN':
          return {
            problem:
              'Several enabled packs hold this airport. X-Plane uses the first and ignores the others.',
            used: warning.winner,
            ignored: warning.others,
          };
      }
    }),
  };
}

const kindsOf = (profile: AddonProfile) =>
  (['scenery', 'plugins', 'scripts', 'aircraft'] as const).filter((kind) => profile[kind] !== null);

/** The pilot's saved add-on setups ("profiles" in the Add-on Manager). */
export function setupsAnswer(state: ProfilesState) {
  return {
    setups: state.profiles.map((profile) => ({
      name: profile.name,
      covers: kindsOf(profile),
      in_use: profile.id === state.activeProfileId,
    })),
    previous_setup_kept: state.hasPrevious,
  };
}

/** The setup with that name, ignoring case; a message when none or several have it. */
export function findSetup(state: ProfilesState, name: string): AddonProfile | string {
  const wanted = name.trim().toLowerCase();
  const matches = state.profiles.filter((profile) => profile.name.trim().toLowerCase() === wanted);
  if (matches.length === 1) return matches[0]!;
  const names = state.profiles.map((profile) => profile.name).join(', ');
  if (matches.length > 1)
    return `Several setups are named "${name}". Rename one in the Add-on Manager.`;
  return names
    ? `No setup is named "${name}". Saved setups: ${names}.`
    : 'No add-on setup is saved yet. The pilot saves one in the Add-on Manager.';
}

export function applyAnswer(outcome: ApplyOutcome) {
  return {
    switched: outcome.changed,
    ...(outcome.locked.length && { left_alone_because_locked: outcome.locked }),
    ...(outcome.failed.length && { could_not_switch: outcome.failed }),
    ...(outcome.simRunning && {
      note: 'X-Plane is running: scenery and plugins change at its next start.',
    }),
  };
}
