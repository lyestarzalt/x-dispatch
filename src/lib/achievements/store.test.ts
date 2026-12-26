import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EarnedLevel } from '@/types/achievements';
import { AchievementStore } from './store';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-achievements-'));
  file = path.join(dir, 'achievements.json');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const level = (id: string, n: number, at = 1000): EarnedLevel => ({
  id,
  level: n,
  at,
  flightId: `flight-${id}-${n}`,
});

describe('AchievementStore', () => {
  it('starts empty and writes nothing until a level is earned', () => {
    const store = new AchievementStore(file);
    expect(store.list()).toEqual([]);
    expect(store.add([])).toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('keeps what was earned across restarts', () => {
    new AchievementStore(file).add([level('greaser', 1), level('stripes', 1)]);
    expect(new AchievementStore(file).list()).toEqual([level('greaser', 1), level('stripes', 1)]);
  });

  it('returns only the new levels, and a level held keeps its first date', () => {
    const store = new AchievementStore(file);
    store.add([level('greaser', 1, 1000)]);
    const added = store.add([level('greaser', 1, 9999), level('greaser', 2, 5000)]);
    expect(added).toEqual([level('greaser', 2, 5000)]);
    expect(new AchievementStore(file).list()).toEqual([
      level('greaser', 1, 1000),
      level('greaser', 2, 5000),
    ]);
  });

  it('never drops a level when the logbook stops reaching it', () => {
    const store = new AchievementStore(file);
    store.add([level('greaser', 1), level('greaser', 2)]);
    // A cleared logbook reaches nothing.
    store.add([]);
    store.add([level('stripes', 1)]);
    expect(
      new AchievementStore(file)
        .list()
        .map((e) => `${e.id}#${e.level}`)
        .sort()
    ).toEqual(['greaser#1', 'greaser#2', 'stripes#1']);
  });

  it('keeps an entry written by a newer release', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 7,
        earned: [{ id: 'notInventedYet', level: 1, at: 5, flightId: null }],
      })
    );
    const store = new AchievementStore(file);
    store.add([level('greaser', 1)]);
    expect(new AchievementStore(file).list().map((e) => e.id)).toEqual([
      'notInventedYet',
      'greaser',
    ]);
  });

  it('falls back to the backup when the file is damaged, and sets the damaged file aside', () => {
    const store = new AchievementStore(file);
    store.add([level('greaser', 1)]);
    store.add([level('stripes', 1)]);
    fs.writeFileSync(file, '{ "version": 1, "earned": [ {"id": "grea');

    const warnings: string[] = [];
    const reopened = new AchievementStore(file, { warn: (m) => warnings.push(m) });
    // The backup is the file before the last write.
    expect(reopened.list()).toEqual([level('greaser', 1)]);
    expect(warnings).toHaveLength(1);
    expect(fs.readdirSync(dir).some((name) => name.includes('.damaged-'))).toBe(true);

    // The logbook is read again on the next sync, which puts back what the backup lacked.
    reopened.add([level('greaser', 1), level('stripes', 1)]);
    expect(new AchievementStore(file).list()).toHaveLength(2);
  });

  it('skips rows that are not a level and keeps the rest', () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        earned: [
          null,
          'x',
          { id: '', level: 1 },
          { id: 'greaser', level: 0 },
          { id: 'greaser', level: 1.5 },
          { id: 'stripes', level: 2, at: 'soon', flightId: 4 },
        ],
      })
    );
    expect(new AchievementStore(file).list()).toEqual([
      { id: 'stripes', level: 2, at: 0, flightId: null },
    ]);
  });

  it('leaves a file it cannot read untouched', () => {
    // A directory where the file should be: present, and not readable as a file.
    fs.mkdirSync(file);
    const warnings: string[] = [];
    const store = new AchievementStore(file, { warn: (m) => warnings.push(m) });
    expect(store.list()).toEqual([]);
    expect(store.add([level('greaser', 1)])).toEqual([level('greaser', 1)]);
    expect(fs.statSync(file).isDirectory()).toBe(true);
    expect(fs.existsSync(`${file}.tmp`)).toBe(false);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
