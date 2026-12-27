/** What a rescan found: the names that are new and the names that are gone. */
export interface ScanDiff {
  added: string[];
  removed: string[];
}

export function scanDiff(before: string[], after: string[]): ScanDiff {
  const was = new Set(before);
  const is = new Set(after);
  return {
    added: after.filter((name) => !was.has(name)),
    removed: before.filter((name) => !is.has(name)),
  };
}

/** The first `max` names and how many are left out, for a one-line summary. */
export function firstNames(names: string[], max = 3): { shown: string; more: number } {
  return { shown: names.slice(0, max).join(', '), more: Math.max(0, names.length - max) };
}

/** One line of a rescan summary: which `rescanNames` text to use and what goes in it. */
export interface ScanDiffLine {
  key: 'added' | 'addedMore' | 'removed' | 'removedMore';
  names: string;
  count: number;
}

/** The lines that say what a rescan found, new names first; empty when nothing changed. */
export function scanDiffLines(diff: ScanDiff, max = 3): ScanDiffLine[] {
  const lines: ScanDiffLine[] = [];
  for (const [names, key] of [
    [diff.added, 'added'],
    [diff.removed, 'removed'],
  ] as const) {
    if (names.length === 0) continue;
    const { shown, more } = firstNames(names, max);
    lines.push({ key: more > 0 ? `${key}More` : key, names: shown, count: more });
  }
  return lines;
}
