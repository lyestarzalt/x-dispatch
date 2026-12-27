/** How many airports the Previous Airport command can go back through. */
const HISTORY_LIMIT = 50;

/**
 * The airports opened this session, in order, with a place in the list:
 * Previous and Next Airport move along it, and opening another airport after
 * going back drops what lay ahead, as a browser's history does.
 */
export function createAirportHistory(limit = HISTORY_LIMIT) {
  let entries: string[] = [];
  let index = -1;
  return {
    /** An airport was opened. Opening the one already shown (a Previous or Next landing) changes nothing. */
    visit(icao: string): void {
      if (entries[index] === icao) return;
      entries = [...entries.slice(0, index + 1), icao].slice(-limit);
      index = entries.length - 1;
    },
    /** The airport before the current one, now the current one; null at the start. */
    back(): string | null {
      if (index <= 0) return null;
      index -= 1;
      return entries[index]!;
    },
    /** The airport that was left by going back; null at the end. */
    forward(): string | null {
      if (index >= entries.length - 1) return null;
      index += 1;
      return entries[index]!;
    },
  };
}
