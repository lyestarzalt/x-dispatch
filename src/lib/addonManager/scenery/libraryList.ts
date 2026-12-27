/**
 * The library names installed scenery provides: the first part of every virtual path a
 * pack's library.txt exports (`opensceneryx`, `ruscenery`), with the packs that export it.
 * A scenery that asks for `opensceneryx/...` finds it only while one of those packs is on.
 */
import type { SceneryEntry } from '../core/types';

export interface LibraryIdentifier {
  identifier: string;
  /** Packs that export it, in scenery_packs.ini order. */
  packs: { folderName: string; enabled: boolean }[];
  /** No pack that exports it is switched on. */
  allOff: boolean;
}

/** Every identifier, sorted by name. */
export function libraryIdentifiers(entries: SceneryEntry[]): LibraryIdentifier[] {
  const byName = new Map<string, LibraryIdentifier>();
  for (const entry of entries) {
    for (const identifier of new Set(entry.classification.libraryExports)) {
      const known = byName.get(identifier) ?? { identifier, packs: [], allOff: true };
      known.packs.push({ folderName: entry.folderName, enabled: entry.enabled });
      if (entry.enabled) known.allOff = false;
      byName.set(identifier, known);
    }
  }
  return [...byName.values()].sort((a, b) => a.identifier.localeCompare(b.identifier));
}
