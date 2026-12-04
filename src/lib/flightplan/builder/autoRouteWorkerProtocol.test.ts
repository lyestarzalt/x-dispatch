import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { airways, waypoints } from '@/lib/db/schema';
import { routerDataOn } from '@/lib/xplaneServices/dataService/navdata/routerQueries';
import { closeTestDb, createTestDb } from '../../../../tests/helpers/db';
import { answerAutoRoute } from './autoRouteWorkerProtocol';
import type { RouterData } from './autoRouter';

// What the worker thread runs: the router on its own database connection, answering one
// request with the route and the trace lines the main process logs.
describe('answerAutoRoute on a database connection', () => {
  const input = {
    departure: { latitude: 50, longitude: -9 },
    from: { latitude: 50, longitude: -9 },
    arrival: { latitude: 50, longitude: -51 },
    to: { latitude: 50, longitude: -51 },
  };

  let data: RouterData;
  beforeEach(async () => {
    const db = await createTestDb();
    const fixes = [
      { waypointId: 'AAAAA', lat: 50, lon: -10 },
      // Inside the search box, which the database query honours.
      { waypointId: 'MMMMM', lat: 56, lon: -30 },
      { waypointId: 'CCCCC', lat: 50, lon: -50 },
    ];
    db.insert(waypoints)
      .values(fixes.map((f) => ({ ...f, region: 'EG', areaCode: 'EG' })))
      .run();
    const segment = { fromRegion: 'EG', toRegion: 'EG', fromNavaidType: 11, toNavaidType: 11 };
    db.insert(airways)
      .values([
        // The straight line, published up to FL250 only.
        {
          ...segment,
          name: 'L10',
          fromFix: 'AAAAA',
          toFix: 'CCCCC',
          isHigh: false,
          baseFl: 50,
          topFl: 250,
          direction: 0,
        },
        // The detour, published for the upper levels.
        {
          ...segment,
          name: 'UL28',
          fromFix: 'AAAAA',
          toFix: 'MMMMM',
          isHigh: true,
          baseFl: 245,
          topFl: 460,
          direction: 0,
        },
        {
          ...segment,
          name: 'UL28',
          fromFix: 'MMMMM',
          toFix: 'CCCCC',
          isHigh: true,
          baseFl: 245,
          topFl: 460,
          direction: 0,
        },
      ])
      .run();
    data = routerDataOn(db);
  });
  afterEach(() => closeTestDb());

  it('routes on the airways in the database and returns the pass trace', () => {
    const high = answerAutoRoute(
      { id: 7, input: { ...input, cruiseAltitudeFt: 36000 }, tracks: [] },
      data
    );
    expect(high.id).toBe(7);
    if (!high.ok) throw new Error(high.message);
    expect(high.result?.routeText).toContain('UL28');
    expect(high.trace.length).toBeGreaterThan(0);

    const low = answerAutoRoute(
      { id: 8, input: { ...input, cruiseAltitudeFt: 20000 }, tracks: [] },
      data
    );
    if (!low.ok) throw new Error(low.message);
    expect(low.result?.routeText).toContain('L10');
  });

  it('answers with the error instead of throwing, so the main process can route in-process', () => {
    const broken: RouterData = {
      ...data,
      airways: () => {
        throw new Error('database is locked');
      },
    };
    const reply = answerAutoRoute(
      { id: 9, input: { ...input, cruiseAltitudeFt: 36000 }, tracks: [] },
      broken
    );
    expect(reply).toMatchObject({ id: 9, ok: false });
    expect(!reply.ok && reply.message).toContain('database is locked');
  });
});
