/**
 * Ranked text search over a short list (settings, actions): every word of the
 * query must be found, accents and case are ignored, and one mistyped letter
 * in a longer word is forgiven.
 */

/** Lower case with accents removed, so "reglages" finds "Réglages". */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export interface SearchField {
  text: string;
  /** How much a hit in this field counts; a title is 1, supporting text less. */
  weight: number;
}

export interface SearchDocument<T> {
  item: T;
  fields: readonly SearchField[];
}

interface PreparedField {
  text: string;
  words: string[];
  weight: number;
}

export interface PreparedDocument<T> {
  item: T;
  fields: PreparedField[];
}

const WORD_BREAK = /[^\p{L}\p{N}]+/u;

/** Folds each field once, so a keystroke only compares strings. */
export function prepareDocuments<T>(
  documents: readonly SearchDocument<T>[]
): PreparedDocument<T>[] {
  return documents.map(({ item, fields }) => ({
    item,
    fields: fields
      .filter((field) => field.text.length > 0)
      .map(({ text, weight }) => {
        const folded = foldText(text);
        return { text: folded, words: folded.split(WORD_BREAK).filter(Boolean), weight };
      }),
  }));
}

/** True when the two words differ by one letter changed, added, dropped or swapped. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA.length > 1 &&
      restB.length > 1 &&
      restA[0] === restB[1] &&
      restA[1] === restB[0] &&
      restA.slice(2) === restB.slice(2))
  );
}

/** Shortest query word a typo is forgiven in; below it one letter is too much of the word. */
const TYPO_MIN_LENGTH = 5;

/** How well one query word sits in one field, 0 to a little over 1. */
function wordScore(word: string, field: PreparedField): number {
  // A word that is most of the field beats the same word in a long sentence.
  const coverage = (0.2 * word.length) / Math.max(field.text.length, word.length);
  if (field.text === word) return 1.2;
  if (field.text.startsWith(word)) return 1 + coverage;
  if (field.words.some((w) => w.startsWith(word))) return 0.8 + coverage;
  if (field.text.includes(word)) return 0.5 + coverage;
  if (
    word.length >= TYPO_MIN_LENGTH &&
    field.words.some((w) => withinOneEdit(word, w.slice(0, word.length)))
  )
    return 0.3;
  return 0;
}

/** The document's score for a folded, split query; 0 when a word is missing everywhere. */
function documentScore<T>(words: readonly string[], document: PreparedDocument<T>): number {
  let total = 0;
  for (const word of words) {
    let best = 0;
    for (const field of document.fields) {
      best = Math.max(best, wordScore(word, field) * field.weight);
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/**
 * The documents that match every word of `query`, best first, at most `limit`.
 * Ties keep the order the documents were given in. An empty query matches nothing.
 */
export function searchDocuments<T>(
  documents: readonly PreparedDocument<T>[],
  query: string,
  limit: number
): T[] {
  const words = foldText(query).split(WORD_BREAK).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { item: T; score: number; order: number }[] = [];
  documents.forEach((document, order) => {
    const score = documentScore(words, document);
    if (score > 0) scored.push({ item: document.item, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((entry) => entry.item);
}

/** `[start, end)` in the text as written. */
export type TextRange = readonly [start: number, end: number];

/**
 * Where the words of `query` sit in `text`, for drawing them stronger. Each
 * word marks its first place at the start of a word, else its first place
 * anywhere; a word found only through a typo marks nothing.
 */
export function matchRanges(text: string, query: string): TextRange[] {
  const words = foldText(query).split(WORD_BREAK).filter(Boolean);
  if (words.length === 0) return [];

  // Folding can drop characters (accents), so remember where each folded one came from.
  let folded = '';
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    for (const ch of foldText(text[i]!)) {
      folded += ch;
      origin.push(i);
    }
  }

  const ranges: [number, number][] = [];
  for (const word of words) {
    let at = -1;
    for (let from = folded.indexOf(word); from !== -1; from = folded.indexOf(word, from + 1)) {
      if (at === -1) at = from;
      if (from === 0 || WORD_BREAK.test(folded[from - 1]!)) {
        at = from;
        break;
      }
    }
    if (at !== -1) ranges.push([origin[at]!, origin[at + word.length - 1]! + 1]);
  }

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
}
