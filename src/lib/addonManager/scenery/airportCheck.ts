/**
 * What the installed scenery means for one airport, checked before a flight starts there:
 * a pack bought for it that is switched off, a pack that will draw without its objects, or
 * a pack hidden behind another one.
 */
import type { SceneryEntry } from '../core/types';

export type AirportSceneryWarning =
  /** Every pack made for the airport is off: X-Plane shows its own airport. */
  | { kind: 'ALL_OFF'; packs: string[] }
  /** The pack X-Plane uses needs libraries that are not installed. */
  | { kind: 'MISSING_LIBRARIES'; pack: string; libraries: string[] }
  /** Several enabled packs declare the airport; only the first is used. */
  | { kind: 'OVERRIDDEN'; winner: string; others: string[] };

/** Warnings for the airport `icao`, most serious first; empty when nothing is wrong. */
export function airportSceneryWarnings(
  entries: SceneryEntry[],
  icao: string
): AirportSceneryWarning[] {
  const wanted = icao.toUpperCase();
  const packs = entries.filter(
    (entry) => !entry.isGlobalAirports && entry.classification.airportIcaos?.includes(wanted)
  );
  if (packs.length === 0) return [];
  const enabled = packs.filter((pack) => pack.enabled);
  const winner = enabled[0];
  if (!winner) return [{ kind: 'ALL_OFF', packs: packs.map((pack) => pack.folderName) }];
  const warnings: AirportSceneryWarning[] = [];
  if (winner.missingLibraries && winner.missingLibraries.length > 0) {
    warnings.push({
      kind: 'MISSING_LIBRARIES',
      pack: winner.folderName,
      libraries: winner.missingLibraries,
    });
  }
  if (enabled.length > 1) {
    warnings.push({
      kind: 'OVERRIDDEN',
      winner: winner.folderName,
      others: enabled.slice(1).map((pack) => pack.folderName),
    });
  }
  return warnings;
}
