/**
 * Auto-route snapshot on the real navigation database: a few hundred city pairs, each pass's
 * route and distance stored to a file, so a change to the router can prove that it changes no
 * route at all (performance work) or show exactly which ones it changes.
 *
 *   AUTOROUTE_SNAPSHOT=write npx vitest run tests/autoRouteSnapshot.test.ts   # before the change
 *   AUTOROUTE_SNAPSHOT=check npx vitest run tests/autoRouteSnapshot.test.ts   # after it
 *
 * The snapshot depends on the installed navdata cycle, so it stays out of git
 * (`AUTOROUTE_SNAPSHOT_FILE`, default `docs/autoroute-snapshot.json`). Skipped without the
 * database or the variable, so CI is untouched. `AUTOROUTE_PROGRESS=<file>` appends one line per
 * pair (time and route) as it goes, to watch a long run.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { drizzleNodeSqlite, openSqlite } from '@/lib/db/client';
import * as schema from '@/lib/db/schema';
import { autoRoute } from '@/lib/flightplan/builder/autoRouteInProcess';
import { resetAutoRouterCacheForTests } from '@/lib/flightplan/builder/autoRouter';
import {
  greatCircleNm,
  isEastbound,
  suggestCruiseAltitudeFt,
} from '@/lib/flightplan/builder/geometry';
import {
  type NatMessage,
  parseNatFeed,
  resetOceanicTracksForTests,
  setNatMessages,
} from '@/lib/flightplan/builder/oceanicTracks';
import type { RangeRingCategory } from '@/types/layers';
import type { NauticalMiles } from '@/types/units';

const DB_PATH =
  process.env.ROUTE_SWEEP_DB ??
  path.join(os.homedir(), 'Library/Application Support/X-Dispatch/xplane-data.db');
const MODE = process.env.AUTOROUTE_SNAPSHOT;
const SNAPSHOT_FILE =
  process.env.AUTOROUTE_SNAPSHOT_FILE ?? path.resolve(__dirname, '../docs/autoroute-snapshot.json');
const PROGRESS_FILE = process.env.AUTOROUTE_PROGRESS;
const ENABLED = (MODE === 'write' || MODE === 'check') && fs.existsSync(DB_PATH);

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => os.tmpdir() } }));
vi.mock('@/lib/utils/logger', () => {
  const noop = new Proxy({}, { get: () => () => {} });
  return { default: new Proxy({}, { get: () => noop }) };
});
const live = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/lib/db', async () => {
  const schemaModule = await import('@/lib/db/schema');
  return {
    ...schemaModule,
    getDb: () => {
      if (!live.db) throw new Error('route snapshot database not loaded');
      return live.db;
    },
  };
});

interface Airport {
  icao: string;
  latitude: number;
  longitude: number;
}

interface Pair {
  from: Airport;
  to: Airport;
  cls: RangeRingCategory;
}

interface Entry {
  /** Each pass the router ran, with its route, timing stripped. */
  passes: string[];
  routeText: string | null;
  distanceNm: NauticalMiles | null;
}

/** Distance bands and how many pairs each gets, so short hops and ocean crossings both count. */
const BANDS: { maxNm: NauticalMiles; count: number; cls: RangeRingCategory }[] = [
  { maxNm: 400, count: 60, cls: 'prop' },
  { maxNm: 400, count: 40, cls: 'jet' },
  { maxNm: 1500, count: 80, cls: 'jet' },
  { maxNm: 4000, count: 50, cls: 'jet' },
  { maxNm: 12000, count: 40, cls: 'jet' },
];
const MIN_NM: NauticalMiles[] = [20, 20, 400, 1500, 4000];
const SEED = 20261204;

/** mulberry32: the same pairs on every run against the same database. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function choosePairs(airports: Airport[]): Pair[] {
  const random = rng(SEED);
  const pairs: Pair[] = [];
  BANDS.forEach((band, i) => {
    let found = 0;
    for (let tries = 0; found < band.count && tries < 200_000; tries++) {
      const from = airports[Math.floor(random() * airports.length)]!;
      const to = airports[Math.floor(random() * airports.length)]!;
      if (from.icao === to.icao) continue;
      const nm = greatCircleNm(from, to);
      if (nm < MIN_NM[i]! || nm > band.maxNm) continue;
      pairs.push({ from, to, cls: band.cls });
      found++;
    }
  });
  return pairs;
}

/** The fixture's two track sets, moved to be valid now, so crossings have tracks to use. */
function tracksValidNow(): NatMessage[] {
  const raw = JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, '../src/lib/flightplan/builder/__fixtures__/nat-2026-10-08.json'),
      'utf8'
    )
  ) as unknown;
  const from = new Date(Date.now() - 3_600_000).toISOString();
  const to = new Date(Date.now() + 6 * 3_600_000).toISOString();
  return parseNatFeed(raw, Date.parse('2026-10-08T05:00:00Z')).map((m) => ({
    ...m,
    validFrom: from,
    validTo: to,
    status: 'current',
    tracks: m.tracks.map((t) => ({ ...t, validFrom: from, validTo: to })),
  }));
}

function route(pair: Pair): Entry {
  const eastbound = isEastbound(pair.from, pair.to);
  const cruise = suggestCruiseAltitudeFt(greatCircleNm(pair.from, pair.to), pair.cls, eastbound);
  const passes: string[] = [];
  const result = autoRoute({
    departure: pair.from,
    arrival: pair.to,
    from: pair.from,
    to: pair.to,
    cruiseAltitudeFt: cruise,
    trace: (m) => passes.push(m.replace(/ \(\d+ms\)$/, '')),
  });
  return {
    passes,
    routeText: result?.routeText ?? null,
    distanceNm: result?.distanceNm ?? null,
  };
}

describe.skipIf(!ENABLED)('auto-route snapshot on the real navigation database', () => {
  let pairs: Pair[] = [];
  const results: Record<string, Entry> = {};
  /** Per pair, for finding the slow ones; not compared. */
  const timings: Record<string, number> = {};
  let elapsedMs = 0;

  beforeAll(() => {
    const sqlite = openSqlite(DB_PATH);
    live.db = drizzleNodeSqlite(sqlite, schema);
    resetOceanicTracksForTests();
    resetAutoRouterCacheForTests();
    setNatMessages(tracksValidNow());
    const airports = (
      sqlite
        .prepare(
          `SELECT icao, lat AS latitude, lon AS longitude FROM airports
           WHERE runway_count >= 3 AND length(icao) = 4 ORDER BY icao`
        )
        .all() as unknown as Airport[]
    ).map((a) => ({ icao: a.icao, latitude: a.latitude, longitude: a.longitude }));
    pairs = choosePairs(airports);
  });

  afterAll(() => {
    if (MODE !== 'write' || Object.keys(results).length === 0) return;
    fs.mkdirSync(path.dirname(SNAPSHOT_FILE), { recursive: true });
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify({ elapsedMs, timings, results }, null, 1));
  });

  it('routes every pair as the snapshot did', () => {
    expect(pairs.length).toBeGreaterThan(200);
    const started = performance.now();
    if (PROGRESS_FILE) fs.writeFileSync(PROGRESS_FILE, `${pairs.length} pairs\n`);
    for (const pair of pairs) {
      const key = `${pair.from.icao}-${pair.to.icao}-${pair.cls}`;
      if (results[key]) continue;
      const t = performance.now();
      results[key] = route(pair);
      timings[key] = Math.round(performance.now() - t);
      if (PROGRESS_FILE) {
        const nm = Math.round(greatCircleNm(pair.from, pair.to));
        fs.appendFileSync(
          PROGRESS_FILE,
          `${String(timings[key]).padStart(7)} ms  ${key}  ${nm} nm  ${results[key].passes.map((p) => p.split(':')[0]).join(' > ')}\n`
        );
      }
    }
    elapsedMs = Math.round(performance.now() - started);
    // Seen in the vitest output, to compare speed before and after a change.
    process.stdout.write(`\nauto-route snapshot: ${pairs.length} pairs in ${elapsedMs} ms\n`);

    if (MODE !== 'check') return;
    const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8')) as {
      elapsedMs: number;
      results: Record<string, Entry>;
    };
    process.stdout.write(`snapshot was written in ${snapshot.elapsedMs} ms\n`);
    const changed = Object.keys(snapshot.results).filter(
      (key) => JSON.stringify(results[key]) !== JSON.stringify(snapshot.results[key])
    );
    const report = changed
      .slice(0, 10)
      .map(
        (key) =>
          `${key}\n  was: ${JSON.stringify(snapshot.results[key])}\n  now: ${JSON.stringify(results[key])}`
      )
      .join('\n');
    expect(Object.keys(results).sort()).toEqual(Object.keys(snapshot.results).sort());
    expect(changed, `${changed.length} routes changed\n${report}`).toEqual([]);
  }, 14_400_000);
});
