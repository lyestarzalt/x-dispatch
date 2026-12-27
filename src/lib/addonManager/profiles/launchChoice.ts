/**
 * The add-on setup a pilot picks in the Launch dialog: nothing, only the scenery the flight
 * needs, or a saved profile. Pure, shared by the dialog and its launch sequence.
 */
import type { SceneryEntry } from '../core/types';
import type { AddonProfile, AddonSetup } from './types';

/** Leave the add-ons as they are. */
export const ADDON_SETUP_NONE = 'none';
/** Switch on only the scenery the loaded flight needs. */
export const ADDON_SETUP_FLIGHT = 'flight';

/**
 * What to hand the profile manager for a choice: a profile id, a one-off setup, or null when
 * nothing is to change (no choice, a profile since deleted, no flight plan to read).
 */
export function launchSetupTarget(
  choice: string,
  profiles: AddonProfile[],
  flightSetup: AddonSetup | null
): string | AddonSetup | null {
  if (choice === ADDON_SETUP_NONE) return null;
  if (choice === ADDON_SETUP_FLIGHT) return flightSetup;
  return profiles.some((profile) => profile.id === choice) ? choice : null;
}

/** The scenery list as it will stand once `target` is applied, for checks made before launch. */
export function sceneryUnderSetup(
  entries: SceneryEntry[],
  target: string | AddonSetup | null,
  profiles: AddonProfile[]
): SceneryEntry[] {
  const setup =
    typeof target === 'string'
      ? (profiles.find((profile) => profile.id === target) ?? null)
      : target;
  if (!setup || setup.scenery === null) return entries;
  const off = new Set(setup.scenery);
  return entries.map((entry) => {
    const enabled = !off.has(entry.folderName);
    return entry.enabled === enabled ? entry : { ...entry, enabled };
  });
}

/** True on the check where X-Plane has just stopped and a setup from before the flight is kept. */
export function shouldOfferRestore(
  wasRunning: boolean,
  isRunning: boolean,
  hasPrevious: boolean
): boolean {
  return wasRunning && !isRunning && hasPrevious;
}
