/**
 * Airport cache pipeline tests.
 * Verifies insertAirports, getAllAirportsFromDb, getAirportCount, and clearAirports
 * against a real in-memory SQLite database via the test helper.
 */
import { eq } from 'drizzle-orm';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeTestDb, createTestDb, getTestDb } from '../../../../../tests/helpers/db';
import type { ParsedAirportEntry } from '../types';

// ---------------------------------------------------------------------------
// Mock Electron globals and logger — not available in the Vitest node environment.
// ---------------------------------------------------------------------------
vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
}));

vi.mock('@/lib/utils/logger', () => {
  const noop = () => {};
  const channel = { info: noop, warn: noop, error: noop, debug: noop };
  return {
    default: {
      info: noop,
      warn: noop,
      error: noop,
      debug: noop,
      main: channel,
      data: channel,
      ipc: channel,
      security: channel,
      launcher: channel,
      tracker: channel,
      addon: channel,
    },
    getLogPath: () => '/tmp/test.log',
  };
});

// ---------------------------------------------------------------------------
// Mock @/lib/db so airportCache uses the test DB instead of the Electron DB.
// The schema tables (airports, airportsCustom, aptFileMeta) are re-exported
// from the real schema module — we only replace getDb.
// ---------------------------------------------------------------------------
vi.mock('@/lib/db', async () => {
  const schema = await import('@/lib/db/schema');
  return {
    ...schema,
    getDb: () => getTestDb(),
  };
});

// Import the module under test AFTER vi.mock() has been registered.
const {
  insertAirports,
  insertCustomAirports,
  getAllAirportsFromDb,
  getAirportCount,
  clearAirports,
  clearCustomAirports,
  detectAptFileChanges,
  updateStoredFileMeta,
  getStoredFileMeta,
  SCANNER_META_PATH,
  SCANNER_VERSION,
  getAirportScenery,
  getAirportName,
  getAirportFacts,
  getAirportsInBounds,
  airportCodes,
  sceneryPackOf,
} = await import('./airportCache');
const { aptFileMeta } = await import('@/lib/db/schema');

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

const FIXTURE_PATH = path.resolve(__dirname, '../../../../../tests/fixtures/apt-sample.dat');

/**
 * Build a minimal ParsedAirportEntry directly — avoids async scanAptFile I/O
 * for fast unit tests while still exercising the full DB round-trip.
 */
function makeEntry(overrides: Partial<ParsedAirportEntry> & { icao: string }): ParsedAirportEntry {
  return {
    icao: overrides.icao,
    name: overrides.name ?? `${overrides.icao} Airport`,
    lat: overrides.lat ?? 0,
    lon: overrides.lon ?? 0,
    type: overrides.type ?? 'land',
    elevation: overrides.elevation,
    runwayCount: overrides.runwayCount,
    primarySurfaceType: overrides.primarySurfaceType,
    data: overrides.data ?? '',
    sourceFile: overrides.sourceFile ?? FIXTURE_PATH,
    city: overrides.city,
    country: overrides.country,
    iataCode: overrides.iataCode,
    faaCode: overrides.faaCode,
    icaoCode: overrides.icaoCode,
    localCode: overrides.localCode,
    regionCode: overrides.regionCode,
    state: overrides.state,
    transitionAlt: overrides.transitionAlt,
    transitionLevel: overrides.transitionLevel,
    towerServiceType: overrides.towerServiceType,
    driveOnLeft: overrides.driveOnLeft,
    guiLabel: overrides.guiLabel,
  };
}

/** Five representative entries mirroring the airports in apt-sample.dat */
const SAMPLE_ENTRIES: ParsedAirportEntry[] = [
  makeEntry({
    icao: 'KJFK',
    name: 'John F Kennedy Intl',
    lat: 40.639925,
    lon: -73.778694,
    type: 'land',
    elevation: 13,
    runwayCount: 4,
    primarySurfaceType: 2,
    country: 'USA United States',
    iataCode: 'JFK',
    faaCode: 'JFK',
    icaoCode: 'KJFK',
    regionCode: 'K6',
    state: 'New York',
    transitionAlt: 18000,
    towerServiceType: 'atc',
    guiLabel: '2D',
  }),
  makeEntry({
    icao: 'EGLL',
    name: 'London Heathrow',
    lat: 51.4775,
    lon: -0.4614,
    type: 'land',
    elevation: 83,
    runwayCount: 2,
    primarySurfaceType: 2,
    country: 'GBR United Kingdom',
    iataCode: 'LHR',
  }),
  makeEntry({
    icao: 'LFPG',
    name: 'Paris - Charles De Gaulle',
    lat: 49.0097,
    lon: 2.5478,
    type: 'land',
    elevation: 392,
    runwayCount: 4,
    primarySurfaceType: 2,
    country: 'FRA France',
    iataCode: 'CDG',
  }),
  makeEntry({
    icao: 'KLAX',
    name: 'Los Angeles Intl',
    lat: 33.9425,
    lon: -118.408,
    type: 'land',
    elevation: 125,
    runwayCount: 4,
    primarySurfaceType: 2,
    country: 'USA United States',
    iataCode: 'LAX',
  }),
  makeEntry({
    icao: 'OTHH',
    name: 'Doha Hamad Intl',
    lat: 25.2731,
    lon: 51.6082,
    type: 'land',
    elevation: 13,
    runwayCount: 2,
    primarySurfaceType: 2,
    country: 'QAT Qatar',
    iataCode: 'DOH',
  }),
];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('airportCache pipeline', () => {
  beforeEach(async () => {
    await createTestDb();
  });

  afterEach(() => {
    closeTestDb();
  });

  // ---- insertAirports + getAirportCount ----

  it('inserts airports and returns correct count', async () => {
    await insertAirports(SAMPLE_ENTRIES);
    expect(getAirportCount()).toBe(SAMPLE_ENTRIES.length);
  });

  it('returns zero count when no airports have been inserted', async () => {
    expect(getAirportCount()).toBe(0);
  });

  // ---- getAllAirportsFromDb ----

  it('getAllAirportsFromDb returns all inserted airports', async () => {
    await insertAirports(SAMPLE_ENTRIES);
    const all = getAllAirportsFromDb();
    expect(all).toHaveLength(SAMPLE_ENTRIES.length);

    const icaos = all.map((a) => a.icao).sort();
    expect(icaos).toEqual(['EGLL', 'KJFK', 'KLAX', 'LFPG', 'OTHH']);
  });

  it('getAllAirportsFromDb preserves IATA codes needed for short VATSIM callsigns', async () => {
    await insertAirports([SAMPLE_ENTRIES[0]!]);

    const all = getAllAirportsFromDb();

    expect(all[0]?.icao).toBe('KJFK');
    expect(all[0]?.iataCode).toBe('JFK');
  });

  // ---- the code X-Plane shows (GitHub #523) ----

  it('hands an airport out under the code X-Plane shows, with its header ID beside it', async () => {
    await insertAirports([
      SAMPLE_ENTRIES[0]!,
      makeEntry({ icao: 'AT5', name: 'Port McNeill', iataCode: 'YMP', localCode: 'CAT5' }),
    ]);

    const all = getAllAirportsFromDb(new Set(['CAT5']));
    const portMcNeill = all.find((a) => a.name === 'Port McNeill');

    expect(portMcNeill).toMatchObject({ icao: 'CAT5', aptId: 'AT5', hasProcedures: true });
    expect(all.find((a) => a.icao === 'KJFK')?.aptId).toBeUndefined();
    expect(getAirportsInBounds(-1, 1, -1, 1).map((a) => a.icao)).toContain('CAT5');
  });

  it('finds an airport by the shown code and by its header ID', async () => {
    await insertAirports([makeEntry({ icao: 'AT5', name: 'Port McNeill', localCode: 'CAT5' })]);

    expect(getAirportName('CAT5')).toBe('Port McNeill');
    expect(getAirportName('AT5')).toBe('Port McNeill');
    expect(getAirportFacts('cat5')).not.toBeNull();
    expect(getAirportScenery('CAT5').source).toBe('default');
  });

  it('works the codes out again when the airports change', async () => {
    await insertAirports([makeEntry({ icao: 'AT5', localCode: 'CAT5' })]);
    expect(airportCodes().shown('AT5')).toBe('CAT5');

    clearAirports();
    await insertAirports([makeEntry({ icao: 'AT5' })]);
    expect(airportCodes().shown('AT5')).toBe('AT5');
  });

  it('getAllAirportsFromDb returns empty array when table is empty', async () => {
    expect(getAllAirportsFromDb()).toEqual([]);
  });

  // ---- coordinate round-trip ----

  it('coordinates survive the insert/query round-trip within float tolerance', async () => {
    const entry = makeEntry({
      icao: 'KJFK',
      name: 'John F Kennedy Intl',
      lat: 40.639925,
      lon: -73.778694,
    });
    await insertAirports([entry]);

    const all = getAllAirportsFromDb();
    const kjfk = all.find((a) => a.icao === 'KJFK');
    expect(kjfk).toBeDefined();
    expect(kjfk!.lat).toBeCloseTo(40.639925, 4);
    expect(kjfk!.lon).toBeCloseTo(-73.778694, 4);
  });

  // ---- Airport type mapping ----

  it('preserves airport type (land/seaplane/heliport) through the round-trip', async () => {
    const entries = [
      makeEntry({ icao: 'TEST', type: 'land', lat: 10, lon: 10 }),
      makeEntry({ icao: 'TSEA', type: 'seaplane', lat: 20, lon: 20 }),
      makeEntry({ icao: 'THEL', type: 'heliport', lat: 30, lon: 30 }),
    ];
    await insertAirports(entries);

    const all = getAllAirportsFromDb();
    const byIcao = Object.fromEntries(all.map((a) => [a.icao, a]));

    expect(byIcao['TEST']?.type).toBe('land');
    expect(byIcao['TSEA']?.type).toBe('seaplane');
    expect(byIcao['THEL']?.type).toBe('heliport');
  });

  // ---- surfaceType derivation ----

  it('derives surfaceType paved for primarySurfaceType=2 (concrete)', async () => {
    await insertAirports([makeEntry({ icao: 'PAVED', primarySurfaceType: 2, lat: 1, lon: 1 })]);
    const all = getAllAirportsFromDb();
    expect(all[0]?.surfaceType).toBe('paved');
  });

  it('derives surfaceType unpaved for primarySurfaceType=3 (turf)', async () => {
    await insertAirports([makeEntry({ icao: 'UNVPD', primarySurfaceType: 3, lat: 1, lon: 1 })]);
    const all = getAllAirportsFromDb();
    expect(all[0]?.surfaceType).toBe('unpaved');
  });

  it('derives surfaceType water for primarySurfaceType=13', async () => {
    await insertAirports([makeEntry({ icao: 'WATER', primarySurfaceType: 13, lat: 1, lon: 1 })]);
    const all = getAllAirportsFromDb();
    expect(all[0]?.surfaceType).toBe('water');
  });

  it('derives surfaceType paved for X-Plane 12 asphalt and concrete shades', async () => {
    await insertAirports([
      makeEntry({ icao: 'RJTT', primarySurfaceType: 35, lat: 1, lon: 1 }),
      makeEntry({ icao: 'CONC', primarySurfaceType: 55, lat: 2, lon: 2 }),
    ]);
    const all = getAllAirportsFromDb();
    expect(all.map((airport) => airport.surfaceType)).toEqual(['paved', 'paved']);
  });

  // ---- clearAirports ----

  it('clearAirports removes all entries', async () => {
    await insertAirports(SAMPLE_ENTRIES);
    expect(getAirportCount()).toBe(SAMPLE_ENTRIES.length);

    clearAirports();
    expect(getAirportCount()).toBe(0);
    expect(getAllAirportsFromDb()).toEqual([]);
  });

  it('clearAirports is idempotent on an already-empty table', async () => {
    clearAirports();
    expect(getAirportCount()).toBe(0);
  });

  // ---- chunked inserts ----

  it('handles batch insert of more than 500 airports in one call', async () => {
    const large = Array.from({ length: 650 }, (_, i) =>
      makeEntry({ icao: `A${String(i).padStart(4, '0')}`, lat: i * 0.01, lon: i * 0.01 })
    );
    await insertAirports(large);
    expect(getAirportCount()).toBe(650);
  });
});

// ---------------------------------------------------------------------------
// Custom scenery airport tests
// ---------------------------------------------------------------------------

describe('custom scenery airports', () => {
  beforeEach(async () => {
    await createTestDb();
  });

  afterEach(() => {
    closeTestDb();
  });

  // ---- insertCustomAirports ----

  it('insertCustomAirports inserts into the custom table and airports are queryable', async () => {
    const customKJFK = makeEntry({
      icao: 'KJFK',
      name: 'KJFK Custom Scenery',
      lat: 40.639925,
      lon: -73.778694,
    });

    await insertCustomAirports([customKJFK]);

    const all = getAllAirportsFromDb();
    expect(all).toHaveLength(1);
    expect(all[0]?.icao).toBe('KJFK');
    expect(all[0]?.name).toBe('KJFK Custom Scenery');
  });

  // ---- clearCustomAirports ----

  it('clearCustomAirports removes custom airports but leaves global airports intact', async () => {
    const globalEntry = makeEntry({
      icao: 'EGLL',
      name: 'London Heathrow',
      lat: 51.4775,
      lon: -0.4614,
    });
    const customEntry = makeEntry({
      icao: 'KJFK',
      name: 'KJFK Custom',
      lat: 40.639925,
      lon: -73.778694,
    });

    await insertAirports([globalEntry]);
    await insertCustomAirports([customEntry]);

    expect(getAllAirportsFromDb()).toHaveLength(2);

    clearCustomAirports();

    const remaining = getAllAirportsFromDb();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.icao).toBe('EGLL');
  });

  // ---- Override behavior ----

  it('custom airport overrides global airport with the same ICAO', async () => {
    const globalKJFK = makeEntry({
      icao: 'KJFK',
      name: 'John F Kennedy Intl',
      lat: 40.639925,
      lon: -73.778694,
    });
    const customKJFK = makeEntry({
      icao: 'KJFK',
      name: 'KJFK Custom Scenery Enhanced',
      lat: 40.641,
      lon: -73.781,
    });

    await insertAirports([globalKJFK]);
    await insertCustomAirports([customKJFK]);

    const all = getAllAirportsFromDb();
    // Only one KJFK should appear
    const kjfkEntries = all.filter((a) => a.icao === 'KJFK');
    expect(kjfkEntries).toHaveLength(1);
    // Custom version wins
    expect(kjfkEntries[0]?.name).toBe('KJFK Custom Scenery Enhanced');
    expect(kjfkEntries[0]?.isCustom).toBe(true);
  });

  // ---- Custom-only airport ----

  it('custom-only airport (no global counterpart) appears in getAllAirportsFromDb', async () => {
    const customOnly = makeEntry({
      icao: 'ZZZZ',
      name: 'Custom Only Airport',
      lat: 10,
      lon: 20,
    });

    await insertCustomAirports([customOnly]);

    const all = getAllAirportsFromDb();
    expect(all).toHaveLength(1);
    expect(all[0]?.icao).toBe('ZZZZ');
    expect(all[0]?.isCustom).toBe(true);
  });

  // ---- Count behavior ----

  it('getAirportCount reflects only global airports (custom table is separate)', async () => {
    const globalEntries = [
      makeEntry({ icao: 'EGLL', lat: 51.4775, lon: -0.4614 }),
      makeEntry({ icao: 'LFPG', lat: 49.0097, lon: 2.5478 }),
    ];
    const customEntry = makeEntry({ icao: 'KJFK', lat: 40.639925, lon: -73.778694 });

    await insertAirports(globalEntries);
    await insertCustomAirports([customEntry]);

    // getAirportCount counts only the global airports table
    expect(getAirportCount()).toBe(2);

    // But getAllAirportsFromDb merges both tables
    expect(getAllAirportsFromDb()).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Cache invalidation tests
// ---------------------------------------------------------------------------

describe('airport scenery source', () => {
  beforeEach(async () => {
    await createTestDb();
  });

  afterEach(() => {
    closeTestDb();
  });

  it('names the pack folder for either path separator, never the full path', () => {
    expect(
      sceneryPackOf('/Users/someone/X-Plane 12/Custom Scenery/TFFJ St Barth/Earth nav data/apt.dat')
    ).toBe('TFFJ St Barth');
    expect(
      sceneryPackOf('E:\\X-Plane 12\\Custom Scenery\\KSEA Demo Area\\Earth nav data\\apt.dat')
    ).toBe('KSEA Demo Area');
    expect(sceneryPackOf(null)).toBeNull();
    expect(sceneryPackOf('apt.dat')).toBeNull();
  });

  it('reports a custom scenery airport with its pack, over the default one', async () => {
    await insertAirports([
      makeEntry({
        icao: 'TFFJ',
        sourceFile: '/xp/Global Scenery/Global Airports/Earth nav data/apt.dat',
      }),
    ]);
    expect(getAirportScenery('tffj')).toEqual({ source: 'default', pack: 'Global Airports' });

    await insertCustomAirports([
      makeEntry({
        icao: 'TFFJ',
        sourceFile: '/xp/Custom Scenery/TFFJ St Barth/Earth nav data/apt.dat',
      }),
    ]);
    expect(getAirportScenery('TFFJ')).toEqual({ source: 'custom', pack: 'TFFJ St Barth' });
  });

  it('says unknown for an airport it does not have, or no airport at all', () => {
    expect(getAirportScenery('ZZZZ')).toEqual({ source: 'unknown', pack: null });
    expect(getAirportScenery(undefined)).toEqual({ source: 'unknown', pack: null });
  });
});

describe('detectAptFileChanges cache invalidation', () => {
  beforeEach(async () => {
    await createTestDb();
  });

  afterEach(() => {
    closeTestDb();
  });

  it('indicates rescan needed when no cached meta exists', async () => {
    const currentFiles = [{ path: '/xplane/apt.dat', mtime: 1000 }];
    const result = detectAptFileChanges(currentFiles);

    expect(result.needsReload).toBe(true);
    expect(result.newFiles).toContain('/xplane/apt.dat');
    expect(result.changedFiles).toHaveLength(0);
    expect(result.deletedFiles).toHaveLength(0);
  });

  it('indicates no rescan needed when cached mtime matches current mtime', async () => {
    // Seed the database with matching metadata
    updateStoredFileMeta(
      [{ path: '/xplane/apt.dat', mtime: 1000 }],
      new Map([['/xplane/apt.dat', 42]])
    );

    const currentFiles = [{ path: '/xplane/apt.dat', mtime: 1000 }];
    const result = detectAptFileChanges(currentFiles);

    expect(result.needsReload).toBe(false);
    expect(result.newFiles).toHaveLength(0);
    expect(result.changedFiles).toHaveLength(0);
    expect(result.deletedFiles).toHaveLength(0);
  });

  it('indicates rescan needed when cached mtime differs from current mtime', async () => {
    // Seed with an older mtime
    updateStoredFileMeta(
      [{ path: '/xplane/apt.dat', mtime: 999 }],
      new Map([['/xplane/apt.dat', 42]])
    );

    const currentFiles = [{ path: '/xplane/apt.dat', mtime: 1000 }];
    const result = detectAptFileChanges(currentFiles);

    expect(result.needsReload).toBe(true);
    expect(result.changedFiles).toContain('/xplane/apt.dat');
    expect(result.newFiles).toHaveLength(0);
    expect(result.deletedFiles).toHaveLength(0);
  });

  it('indicates rescan needed when the stored scanner version is older than this build', async () => {
    updateStoredFileMeta(
      [{ path: '/xplane/apt.dat', mtime: 1000 }],
      new Map([['/xplane/apt.dat', 42]])
    );
    // Pretend the cache was written by an older scanner.
    getTestDb()
      .update(aptFileMeta)
      .set({ mtime: SCANNER_VERSION - 1 })
      .where(eq(aptFileMeta.path, SCANNER_META_PATH))
      .run();

    const result = detectAptFileChanges([{ path: '/xplane/apt.dat', mtime: 1000 }]);

    expect(result.needsReload).toBe(true);
    expect(result.scannerChanged).toBe(true);
    expect(result.deletedFiles).toHaveLength(0);
  });

  it('does not report the scanner version row as a file', async () => {
    updateStoredFileMeta(
      [{ path: '/xplane/apt.dat', mtime: 1000 }],
      new Map([['/xplane/apt.dat', 42]])
    );
    expect([...getStoredFileMeta().keys()]).toEqual(['/xplane/apt.dat']);
  });

  it('indicates rescan needed when a new file appears that is not in cache', async () => {
    // Seed with only one file
    updateStoredFileMeta(
      [{ path: '/xplane/global/apt.dat', mtime: 500 }],
      new Map([['/xplane/global/apt.dat', 10]])
    );

    // Now two files are present — the second one is new
    const currentFiles = [
      { path: '/xplane/global/apt.dat', mtime: 500 },
      { path: '/xplane/custom/apt.dat', mtime: 800 },
    ];
    const result = detectAptFileChanges(currentFiles);

    expect(result.needsReload).toBe(true);
    expect(result.newFiles).toContain('/xplane/custom/apt.dat');
    expect(result.changedFiles).toHaveLength(0);
    expect(result.deletedFiles).toHaveLength(0);
  });

  it('indicates rescan needed when a cached file has been deleted', async () => {
    // Seed with two files
    updateStoredFileMeta(
      [
        { path: '/xplane/global/apt.dat', mtime: 500 },
        { path: '/xplane/custom/apt.dat', mtime: 800 },
      ],
      new Map([
        ['/xplane/global/apt.dat', 10],
        ['/xplane/custom/apt.dat', 5],
      ])
    );

    // Only one file remains on disk
    const currentFiles = [{ path: '/xplane/global/apt.dat', mtime: 500 }];
    const result = detectAptFileChanges(currentFiles);

    expect(result.needsReload).toBe(true);
    expect(result.deletedFiles).toContain('/xplane/custom/apt.dat');
    expect(result.changedFiles).toHaveLength(0);
    expect(result.newFiles).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Regression: updateStoredFileMeta must tolerate duplicate paths in input.
// In v1.8 the Custom Scenery walker (findCustomSceneryAptFiles) gained .lnk
// support and started producing the same physical apt.dat path twice when a
// shortcut resolves to a folder already covered by a sibling — once for the
// real directory entry, once for the resolved shortcut target. The bulk
// INSERT then died on `UNIQUE constraint failed: apt_file_meta.path`,
// surfacing to users as "trouble reading the airports" with that exact
// SQLite message (reported by a user on v1.8.0).
// ---------------------------------------------------------------------------

describe('updateStoredFileMeta — duplicate path tolerance (regression for v1.8 .lnk dedup bug)', () => {
  beforeEach(async () => {
    await createTestDb();
  });

  afterEach(() => {
    closeTestDb();
  });

  it('does not throw on a file list containing duplicate paths', async () => {
    const files = [
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 },
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 }, // same path, identical mtime
    ];
    const counts = new Map([['/xplane/custom/KLAX/apt.dat', 1]]);

    expect(() => updateStoredFileMeta(files, counts)).not.toThrow();
  });

  it('persists exactly one row per unique path when the input has duplicates', async () => {
    const files = [
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 },
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 },
      { path: '/xplane/custom/EGLL/apt.dat', mtime: 200 },
    ];
    const counts = new Map([
      ['/xplane/custom/KLAX/apt.dat', 1],
      ['/xplane/custom/EGLL/apt.dat', 1],
    ]);

    updateStoredFileMeta(files, counts);

    // Reload via detectAptFileChanges to introspect the persisted rows
    // without exporting an internal-only helper. A fresh scan with the same
    // file list as the unique set should report "no rescan needed".
    const result = detectAptFileChanges([
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 },
      { path: '/xplane/custom/EGLL/apt.dat', mtime: 200 },
    ]);
    expect(result.needsReload).toBe(false);
    expect(result.newFiles).toEqual([]);
    expect(result.changedFiles).toEqual([]);
    expect(result.deletedFiles).toEqual([]);
  });

  it('keeps the last mtime when the same path appears with different mtimes', async () => {
    // If a future producer hands us conflicting mtimes for the same path,
    // we want last-write-wins behavior rather than a hard failure.
    const files = [
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 100 },
      { path: '/xplane/custom/KLAX/apt.dat', mtime: 500 },
    ];
    const counts = new Map([['/xplane/custom/KLAX/apt.dat', 1]]);

    expect(() => updateStoredFileMeta(files, counts)).not.toThrow();

    // Scanning with mtime=500 should match the stored row (no rescan).
    const result = detectAptFileChanges([{ path: '/xplane/custom/KLAX/apt.dat', mtime: 500 }]);
    expect(result.needsReload).toBe(false);
  });
});
