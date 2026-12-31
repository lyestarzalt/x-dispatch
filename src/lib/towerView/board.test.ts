import { describe, expect, it } from 'vitest';
import { destinationPoint } from '@/lib/flightplan/builder/geometry';
import type { NetworkPilot } from '@/types/networkTraffic';
import { type BoardAirport, firstRouteFix, linedUpWith, towerBoard, towerStrip } from './board';

/** Algiers (DAAG), runway 27's threshold at the east end, landed heading 270 true. */
const DAAG: BoardAirport = {
  icao: 'DAAG',
  latitude: 36.691,
  longitude: 3.2154,
  runwayEnds: [
    { name: '27', latitude: 36.6909, longitude: 3.2391, headingDeg: 270 },
    { name: '09', latitude: 36.6909, longitude: 3.1958, headingDeg: 90 },
  ],
};

let nextId = 1;
function pilot(
  over: Partial<NetworkPilot> & { from?: string | null; to?: string | null }
): NetworkPilot {
  const { from = 'LFPG', to = 'DAAG', ...rest } = over;
  return {
    network: 'vatsim',
    id: nextId++,
    callsign: `TST${nextId}`,
    name: '',
    latitude: DAAG.latitude,
    longitude: DAAG.longitude,
    altitudeFt: 0,
    groundspeedKts: 0,
    headingDeg: 0,
    transponder: null,
    onGround: true,
    flightPlan: {
      flightRules: 'IFR',
      aircraft: 'A320',
      departure: from,
      arrival: to,
      alternate: null,
      cruiseAltitudeFt: 35000,
      route: '',
    },
    ...rest,
  };
}

/** A place `nm` from runway 27's threshold on its extended centreline, out on the approach. */
function onFinal27(nm: number) {
  return destinationPoint(DAAG.runwayEnds[0]!, 90, nm);
}

describe('linedUpWith', () => {
  it('names the runway an aircraft is on the centreline of and heading for', () => {
    expect(linedUpWith({ ...onFinal27(6), headingDeg: 268 }, DAAG.runwayEnds)).toBe('27');
  });

  it('names none for an aircraft crossing the centreline or too far out', () => {
    expect(linedUpWith({ ...onFinal27(6), headingDeg: 180 }, DAAG.runwayEnds)).toBeNull();
    expect(linedUpWith({ ...onFinal27(30), headingDeg: 270 }, DAAG.runwayEnds)).toBeNull();
  });
});

describe('towerStrip', () => {
  it('reads an arrival in the air with its time to run', () => {
    const strip = towerStrip(
      pilot({ ...onFinal27(6), onGround: false, groundspeedKts: 140, headingDeg: 270 }),
      DAAG
    );
    expect(strip).toMatchObject({ kind: 'arrival', state: 'final', runway: '27' });
    // Some 7 NM from the airport's middle at 140 kt.
    expect(strip?.minutesOut).toBe(3);
  });

  it('reads an arrival not lined up as inbound', () => {
    const at = destinationPoint(DAAG, 0, 40);
    const strip = towerStrip(
      pilot({ ...at, onGround: false, groundspeedKts: 280, headingDeg: 180 }),
      DAAG
    );
    expect(strip).toMatchObject({ kind: 'arrival', state: 'inbound', runway: null });
  });

  it('reads the ground states of both directions from the speed', () => {
    expect(towerStrip(pilot({ groundspeedKts: 0 }), DAAG)?.state).toBe('parked');
    expect(towerStrip(pilot({ groundspeedKts: 15 }), DAAG)?.state).toBe('taxiIn');
    expect(towerStrip(pilot({ groundspeedKts: 45 }), DAAG)?.state).toBe('landing');
    const leaving = { from: 'DAAG', to: 'LFPG' };
    expect(towerStrip(pilot({ ...leaving, groundspeedKts: 0 }), DAAG)?.state).toBe('atStand');
    expect(towerStrip(pilot({ ...leaving, groundspeedKts: 15 }), DAAG)?.state).toBe('taxiOut');
    expect(towerStrip(pilot({ ...leaving, groundspeedKts: 45 }), DAAG)?.state).toBe('rolling');
  });

  it('keeps a departure until it is well away', () => {
    const near = destinationPoint(DAAG, 0, 10);
    const far = destinationPoint(DAAG, 0, 60);
    const away = { from: 'DAAG', to: 'LFPG', onGround: false, groundspeedKts: 250 };
    expect(towerStrip(pilot({ ...away, ...near }), DAAG)?.state).toBe('airborne');
    expect(towerStrip(pilot({ ...away, ...far }), DAAG)).toBeNull();
  });

  it('leaves out other airports, pilots without a plan and arrivals still far away', () => {
    expect(towerStrip(pilot({ from: 'EGLL', to: 'LFPG' }), DAAG)).toBeNull();
    expect(towerStrip(pilot({ flightPlan: null }), DAAG)).toBeNull();
    const far = destinationPoint(DAAG, 0, 200);
    expect(towerStrip(pilot({ ...far, onGround: false, groundspeedKts: 450 }), DAAG)).toBeNull();
    // Still on the ground at the other end.
    const paris = { latitude: 49.0097, longitude: 2.5479 };
    expect(towerStrip(pilot({ ...paris }), DAAG)).toBeNull();
  });
});

describe('towerBoard', () => {
  it('orders arrivals by how near touchdown they are', () => {
    const final = pilot({
      callsign: 'FINAL',
      ...onFinal27(5),
      onGround: false,
      groundspeedKts: 140,
      headingDeg: 270,
    });
    const inbound = pilot({
      callsign: 'INBOUND',
      ...destinationPoint(DAAG, 0, 50),
      onGround: false,
      groundspeedKts: 300,
    });
    const nearer = pilot({
      callsign: 'NEARER',
      ...destinationPoint(DAAG, 0, 20),
      onGround: false,
      groundspeedKts: 250,
    });
    const parked = pilot({ callsign: 'PARKED' });
    const board = towerBoard([parked, inbound, final, nearer], DAAG);
    expect(board.arrivals.map((s) => s.pilot.callsign)).toEqual([
      'FINAL',
      'NEARER',
      'INBOUND',
      'PARKED',
    ]);
    expect(board.departures).toEqual([]);
  });

  it('orders departures by how near leaving the ground they are', () => {
    const leaving = { from: 'DAAG', to: 'LFPG' };
    const board = towerBoard(
      [
        pilot({ callsign: 'STAND', ...leaving }),
        pilot({
          callsign: 'GONE',
          ...leaving,
          ...destinationPoint(DAAG, 0, 8),
          onGround: false,
          groundspeedKts: 220,
        }),
        pilot({ callsign: 'TAXI', ...leaving, groundspeedKts: 12 }),
        pilot({ callsign: 'ROLL', ...leaving, groundspeedKts: 90 }),
      ],
      DAAG
    );
    expect(board.departures.map((s) => s.pilot.callsign)).toEqual([
      'ROLL',
      'TAXI',
      'STAND',
      'GONE',
    ]);
  });
});

describe('firstRouteFix', () => {
  it('skips the speed and level group and DCT', () => {
    expect(firstRouteFix('N0450F360 DCT ANEKI Y163 HERBI')).toBe('ANEKI');
    expect(firstRouteFix('MARUN7F/25C MARUN Y152')).toBe('MARUN7F');
    expect(firstRouteFix('')).toBeNull();
  });
});
