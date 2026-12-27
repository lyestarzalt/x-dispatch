/** What the palette searches: everything, or one kind picked with a first character. */
export type PaletteScope = 'all' | 'actions' | 'airports' | 'settings';

/** The first character that narrows the search to one kind, as in a code editor's palette. */
export const PALETTE_PREFIXES = {
  actions: '>',
  airports: '@',
  settings: '#',
} as const satisfies Record<Exclude<PaletteScope, 'all'>, string>;

export interface PaletteQuery {
  scope: PaletteScope;
  /** What was typed after the prefix, trimmed. */
  text: string;
}

/** Splits what was typed into the kind asked for and the words to look up. */
export function parsePaletteQuery(raw: string): PaletteQuery {
  const typed = raw.trimStart();
  for (const [scope, prefix] of Object.entries(PALETTE_PREFIXES)) {
    if (typed.startsWith(prefix)) {
      return { scope: scope as PaletteScope, text: typed.slice(prefix.length).trim() };
    }
  }
  return { scope: 'all', text: typed.trim() };
}

/** Most recent picks kept. */
export const PALETTE_RECENT_LIMIT = 5;

/** `recent` with `id` moved to the front, without repeats, at most `PALETTE_RECENT_LIMIT` long. */
export function withRecent(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, PALETTE_RECENT_LIMIT);
}
