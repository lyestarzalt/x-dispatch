import type { EarnedLevel } from '@/types/achievements';

/** Locale keys of the three metals, lowest first. */
export const METAL_KEYS = ['bronze', 'silver', 'gold'] as const;

/** The highest level per achievement, in the order first seen. */
export function highestLevels(earned: EarnedLevel[]): EarnedLevel[] {
  const top = new Map<string, EarnedLevel>();
  for (const entry of earned) {
    const held = top.get(entry.id);
    if (!held || entry.level > held.level) top.set(entry.id, entry);
  }
  return [...top.values()];
}
