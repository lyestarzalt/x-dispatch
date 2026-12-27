/**
 * What the pilot writes down about an add-on: a note, a link to where it came from and,
 * for scenery (which carries no version of its own), the version they installed. Kept per
 * X-Plane folder in the app's data folder, never inside X-Plane.
 */
import * as fs from 'fs';
import * as path from 'path';
import { isRecord } from '@/lib/utils/typeGuards';
import { type AddonNote, type AddonNotes, cleanNote } from './note';

export * from './note';

const NOTES_FILE = 'addon_notes.json';

function isEmpty(note: AddonNote): boolean {
  return note.note === '' && note.link === '' && note.version === '';
}

function parseNotes(value: unknown): AddonNotes {
  if (!isRecord(value)) return {};
  const notes: AddonNotes = {};
  for (const [key, raw] of Object.entries(value)) {
    const note = cleanNote(raw);
    if (note && !isEmpty(note)) notes[key] = note;
  }
  return notes;
}

export class AddonNotesStore {
  private readonly filePath: string;

  constructor(
    appDataPath: string,
    private readonly xplanePath: string
  ) {
    this.filePath = path.join(appDataPath, NOTES_FILE);
  }

  private readFile(): Record<string, unknown> {
    try {
      const data: unknown = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      if (isRecord(data) && isRecord(data.byXPlanePath)) return data.byXPlanePath;
    } catch {
      // No file yet, or one that cannot be read: start empty.
    }
    return {};
  }

  /** This install's notes; empty when none were written. */
  read(): AddonNotes {
    return parseNotes(this.readFile()[this.xplanePath]);
  }

  /** Written beside the file and renamed over it. Throws when the disk refuses. */
  private update(change: (current: AddonNotes) => AddonNotes): AddonNotes {
    const all = this.readFile();
    const next = change(parseNotes(all[this.xplanePath]));
    const content = JSON.stringify(
      { version: 1, byXPlanePath: { ...all, [this.xplanePath]: next } },
      null,
      2
    );
    const temp = `${this.filePath}.tmp`;
    fs.writeFileSync(temp, content, 'utf-8');
    fs.renameSync(temp, this.filePath);
    return next;
  }

  /** Keep `note` under `key`; a note with every field empty removes the key. */
  set(key: string, note: AddonNote): AddonNotes {
    return this.update((current) => {
      const next = { ...current };
      if (isEmpty(note)) delete next[key];
      else next[key] = note;
      return next;
    });
  }

  /** Carry a note over when its add-on's folder is renamed. Nothing is written without a note. */
  rename(oldKey: string, newKey: string): void {
    if (!(oldKey in this.read())) return;
    this.update((current) => {
      const { [oldKey]: note, ...rest } = current;
      return note ? { ...rest, [newKey]: note } : rest;
    });
  }
}
