/**
 * What the pilot writes down about an add-on: a note, a link to where it came from and,
 * for scenery (which carries no version of its own), the version they installed. The file
 * that keeps them is `store.ts`; this part has no file access, so the window can use it.
 */
import { isRecord } from '@/lib/utils/typeGuards';

export type NoteModule = 'scenery' | 'plugins' | 'aircraft';
export const NOTE_MODULES: NoteModule[] = ['scenery', 'plugins', 'aircraft'];

export interface AddonNote {
  note: string;
  /** An http(s) address, or empty. */
  link: string;
  version: string;
}

/** Notes by `noteKey`. */
export type AddonNotes = Record<string, AddonNote>;

export const NOTE_LIMITS = { note: 2000, link: 500, version: 40 } as const;

/** `scenery:Aerosoft - LFMN`, `aircraft:Laminar Research/Cessna 172 SP`. */
export function noteKey(module: NoteModule, folderName: string): string {
  return `${module}:${folderName}`;
}

/** Only web addresses are kept: the link is opened in the browser. */
export function isWebLink(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * A note from untrusted input, trimmed; null when a field is of the wrong kind, too long,
 * or the link is not a web address.
 */
export function cleanNote(input: unknown): AddonNote | null {
  if (!isRecord(input)) return null;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim().length <= max ? value.trim() : null;
  const note = text(input.note ?? '', NOTE_LIMITS.note);
  const link = text(input.link ?? '', NOTE_LIMITS.link);
  const version = text(input.version ?? '', NOTE_LIMITS.version);
  if (note === null || link === null || version === null) return null;
  if (link !== '' && !isWebLink(link)) return null;
  return { note, link, version };
}
