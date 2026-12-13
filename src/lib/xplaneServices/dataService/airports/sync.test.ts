/**
 * Airport cache sync against a real folder: a scenery change is applied
 * without reading Global Airports again, and leaves the cache exactly as a
 * full rescan would.
 */
import * as fs from 'fs';
import * as os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTestDb, createTestDb, getTestDb } from '../../../../../tests/helpers/db';
import type { AirportProgressEvent } from '../types';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
}));

vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return {
    default: { info: noop, warn: noop, error: noop, debug: noop, main: channel, data: channel },
    getLogPath: () => '/tmp/test.log',
  };
});

vi.mock('@/lib/db', async () => {
  const schema = await import('@/lib/db/schema');
  return { ...schema, getDb: () => getTestDb() };
});

const { syncAirportCache, resyncCustomScenery } = await import('./index');
const { airports, airportsCustom, aptFileMeta } = await import('@/lib/db/schema');
const { getAptDataPath } = await import('../paths');

const FIXTURE = fs
  .readFileSync(path.resolve(__dirname, '../../../../../tests/fixtures/apt-sample.dat'), 'utf8')
  .split('\n');
const HEADER = 'A\n1200 Generated for a test\n\n';

/** The fixture's rows for one airport, from its `1` row up to the next airport. */
function block(icao: string): string {
  const start = FIXTURE.findIndex((line) => new RegExp(`^1\\s+\\S+ \\d \\d ${icao} `).test(line));
  if (start < 0) throw new Error(`${icao} is not in the fixture`);
  let end = FIXTURE.findIndex((line, i) => i > start && /^(1|16|17)\s/.test(line));
  if (end < 0) end = FIXTURE.length;
  return FIXTURE.slice(start, end).join('\n');
}

const DAAE = block('DAAE');
const DAAG = block('DAAG');

let root: string;
let clock = 1_700_000_000;

function writeApt(file: string, blocks: string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${HEADER}${blocks.join('\n')}\n99\n`);
  // Every write gets its own whole-second mtime, so a change is always seen.
  clock += 10;
  fs.utimesSync(file, clock, clock);
}

function packApt(pack: string): string {
  return path.join(root, 'Custom Scenery', pack, 'Earth nav data', 'apt.dat');
}

function writePack(pack: string, blocks: string[]): void {
  writeApt(packApt(pack), blocks);
}

/** Everything the sync stores, in a stable order. */
function cacheContents() {
  const db = getTestDb();
  const byIcao = <T extends { icao: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.icao.localeCompare(b.icao));
  return {
    airports: byIcao(db.select().from(airports).all()),
    custom: byIcao(db.select().from(airportsCustom).all()),
    files: db
      .select()
      .from(aptFileMeta)
      .all()
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** What a scan from an empty cache stores for the folder as it is now. */
async function fullRescanContents() {
  const db = getTestDb();
  db.delete(airports).run();
  db.delete(airportsCustom).run();
  db.delete(aptFileMeta).run();
  await syncAirportCache(root);
  return cacheContents();
}

async function sync() {
  const phases: AirportProgressEvent['phase'][] = [];
  const result = await syncAirportCache(root, (event) => phases.push(event.phase));
  return { result, phases };
}

beforeEach(async () => {
  await createTestDb();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-airport-sync-'));
  writeApt(getAptDataPath(root), [DAAG, DAAE]);
  writePack('Bejaia', [DAAE.replace('Soummam-Abane Ramdane', 'Bejaia Custom')]);
  await syncAirportCache(root);
});

afterEach(() => {
  closeTestDb();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('syncAirportCache after a scenery change', () => {
  it('reads nothing again when no file changed', async () => {
    const { result, phases } = await sync();
    expect(result.fromCache).toBe(true);
    expect(phases).not.toContain('global');
    expect(phases).not.toContain('custom');
  });

  it('applies an added pack without reading Global Airports', async () => {
    writePack('Algiers', [
      DAAG.replace('Houari Boumediene', 'Algiers Custom'),
      DAAE.replace(/ DAAE .*/, ' XTST Test Field'),
    ]);

    const { result, phases } = await sync();

    expect(phases).not.toContain('global');
    expect(phases).toContain('custom');
    expect(result.fromCache).toBe(false);
    expect(result.count).toBe(3);
    expect(result.breakdown).toEqual({
      globalAirports: 0,
      customScenery: 3,
      customSceneryPacks: 2,
    });
    const applied = cacheContents();
    expect(applied.airports.map((a) => a.name)).toEqual([
      'Bejaia Custom',
      'Algiers Custom',
      'Test Field',
    ]);
    expect(applied).toEqual(await fullRescanContents());
  });

  it('applies a changed pack without reading Global Airports', async () => {
    writePack('Bejaia', [DAAE.replace('Soummam-Abane Ramdane', 'Bejaia Second Version')]);

    const { phases } = await sync();

    expect(phases).not.toContain('global');
    const applied = cacheContents();
    expect(applied.airports.find((a) => a.icao === 'DAAE')?.name).toBe('Bejaia Second Version');
    expect(applied).toEqual(await fullRescanContents());
  });

  it('is up to date on the start after a scenery change', async () => {
    writePack('Algiers', [DAAG.replace('Houari Boumediene', 'Algiers Custom')]);
    await sync();

    const { result } = await sync();

    expect(result.fromCache).toBe(true);
  });

  it('reads Global Airports again when a pack is gone, to bring back what it replaced', async () => {
    fs.rmSync(path.join(root, 'Custom Scenery', 'Bejaia'), { recursive: true });

    const { phases } = await sync();

    expect(phases).toContain('global');
    const rebuilt = cacheContents();
    expect(rebuilt.airports.find((a) => a.icao === 'DAAE')?.name).toBe('Soummam-Abane Ramdane');
    expect(rebuilt).toEqual(await fullRescanContents());
  });

  it('reads Global Airports again when a pack no longer has one of its airports', async () => {
    writePack('Bejaia', [DAAG.replace('Houari Boumediene', 'Algiers From Bejaia Pack')]);

    const { phases } = await sync();

    expect(phases).toContain('global');
    expect(cacheContents()).toEqual(await fullRescanContents());
  });

  it('reads Global Airports again when that file changed', async () => {
    writeApt(getAptDataPath(root), [DAAG]);

    const { phases } = await sync();

    expect(phases).toContain('global');
  });
});

describe('resyncCustomScenery from the add-on manager', () => {
  it('shows an installed pack at once and needs no rescan on the next start', async () => {
    writePack('Algiers', [DAAG.replace('Houari Boumediene', 'Algiers Custom')]);

    const { count, diff } = await resyncCustomScenery(root);

    expect(count).toBe(2);
    expect(diff).toBe(1);
    const applied = cacheContents();
    expect(applied.airports.find((a) => a.icao === 'DAAG')?.name).toBe('Algiers Custom');
    const { result, phases } = await sync();
    expect(result.fromCache).toBe(true);
    expect(phases).not.toContain('global');
    expect(applied).toEqual(await fullRescanContents());
  });

  it('leaves a removed pack to a full rescan on the next start', async () => {
    fs.rmSync(path.join(root, 'Custom Scenery', 'Bejaia'), { recursive: true });

    const { count, diff } = await resyncCustomScenery(root);

    expect(count).toBe(0);
    expect(diff).toBe(-1);
    const { phases } = await sync();
    expect(phases).toContain('global');
    expect(cacheContents().airports.find((a) => a.icao === 'DAAE')?.name).toBe(
      'Soummam-Abane Ramdane'
    );
  });
});
