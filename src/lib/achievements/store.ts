import * as fs from 'fs';
import { errorMessage } from '@/lib/utils/errors';
import { isRecord } from '@/lib/utils/typeGuards';
import type { EarnedLevel } from '@/types/achievements';

const FILE_VERSION = 1;

interface StoreLog {
  warn: (message: string) => void;
}

function parse(text: string): EarnedLevel[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || !Array.isArray(data.earned)) return null;
  const earned: EarnedLevel[] = [];
  for (const row of data.earned as unknown[]) {
    if (!isRecord(row)) continue;
    const { id, level, at, flightId } = row;
    if (typeof id !== 'string' || !id) continue;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1) continue;
    earned.push({
      id,
      level,
      at: typeof at === 'number' && Number.isFinite(at) ? at : 0,
      flightId: typeof flightId === 'string' ? flightId : null,
    });
  }
  return earned;
}

/**
 * The levels a pilot has earned, kept in a file of their own beside the logbook. The file only
 * grows: `add` never removes a level, so deleting flights, clearing the logbook or a later
 * release moving a threshold cannot take a medal back. An entry this version does not know (one
 * written by a newer release) is kept as it is.
 *
 * Every write goes to a temporary file that then replaces the real one, with the file before it
 * kept as `.bak`. A file that cannot be read is set aside, never overwritten.
 */
export class AchievementStore {
  private earned: EarnedLevel[] | null = null;
  /** False once the file could not be read for a reason other than being absent or damaged. */
  private writable = true;

  constructor(
    private readonly file: string,
    private readonly log: StoreLog = { warn: () => undefined }
  ) {}

  list(): EarnedLevel[] {
    return this.load().map((e) => ({ ...e }));
  }

  /** Adds the levels not yet held and returns them. Levels already held keep their first date. */
  add(levels: readonly EarnedLevel[]): EarnedLevel[] {
    const earned = this.load();
    const held = new Set(earned.map((e) => `${e.id}#${e.level}`));
    const added: EarnedLevel[] = [];
    for (const level of levels) {
      const key = `${level.id}#${level.level}`;
      if (held.has(key)) continue;
      held.add(key);
      const entry = { ...level };
      earned.push(entry);
      added.push({ ...entry });
    }
    if (added.length) this.write(earned);
    return added;
  }

  private get backup(): string {
    return `${this.file}.bak`;
  }

  private load(): EarnedLevel[] {
    if (this.earned) return this.earned;
    this.earned = this.read(this.file) ?? this.read(this.backup) ?? [];
    return this.earned;
  }

  /** Null when the file is absent or cannot be used. */
  private read(file: string): EarnedLevel[] | null {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        // Present but unreadable (permissions, a locked disk): writing now could replace good data.
        this.writable = false;
        this.log.warn(`Achievements file could not be read, left untouched: ${file}`);
      }
      return null;
    }
    const earned = parse(text);
    if (earned) return earned;
    const aside = `${file}.damaged-${Date.now()}`;
    try {
      fs.renameSync(file, aside);
      this.log.warn(`Achievements file was damaged and set aside as ${aside}`);
    } catch {
      this.writable = false;
      this.log.warn(`Achievements file is damaged and could not be set aside: ${file}`);
    }
    return null;
  }

  private write(earned: EarnedLevel[]): void {
    if (!this.writable) return;
    const temporary = `${this.file}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify({ version: FILE_VERSION, earned }, null, 2));
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.backup);
      fs.renameSync(temporary, this.file);
    } catch (err) {
      // What was earned stays in memory and is written with the next level.
      this.log.warn(`Achievements could not be saved: ${errorMessage(err)}`);
    }
  }
}
