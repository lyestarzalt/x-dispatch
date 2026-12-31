import { describe, expect, it } from 'vitest';
import { haversineDistance } from '@/lib/utils/geomath';
import type { Navaid } from '@/types/navigation';
import {
  WINDSOCK_LIFTS,
  isNearOnly,
  navaidFieldObjects,
  parseApproachLights,
  parseFieldObjects,
  windForSocks,
  windsockLiftIndex,
  windsockSwing,
} from './fieldObjects';

describe('parseFieldObjects', () => {
  it('reads windsocks, lit or not, and the beacon by its kind', () => {
    const found = parseFieldObjects(
      ['19 50.0300 8.5600 1 WS', '19 50.0400 8.5700 0 WS', '18 50.0500 8.5800 1 BCN'].join('\n')
    );
    expect(found.map((item) => item.kind)).toEqual(['windsockLit', 'windsock', 'beacon']);
    expect(found[0]).toMatchObject({ latitude: 50.03, longitude: 8.56 });
  });

  it('leaves out "no beacon" and a row with a number missing', () => {
    expect(parseFieldObjects('18 50.05 8.58 0 none\n19 50.03 WS')).toEqual([]);
  });

  it('spreads a PAPI as four units 9 m apart across the approach', () => {
    // Facing north: the row runs east to west through the point given.
    const units = parseFieldObjects('21 50.0000 8.0000 2 0.00 3.00 36 PAPI');
    expect(units).toHaveLength(4);
    expect(units.every((unit) => unit.kind === 'papi' && unit.heading === 0)).toBe(true);
    expect(units.every((unit) => Math.abs(unit.latitude - 50) < 1e-9)).toBe(true);
    const [first, second, , last] = units;
    const gap = (a: typeof first, b: typeof first) =>
      haversineDistance(a?.latitude ?? 0, a?.longitude ?? 0, b?.latitude ?? 0, b?.longitude ?? 0);
    expect(gap(first, second)).toBeCloseTo(9, 1);
    expect(gap(first, last)).toBeCloseTo(27, 1);
    expect(((first?.longitude ?? 0) + (last?.longitude ?? 0)) / 2).toBeCloseTo(8, 9);
  });

  it('stands a VASI as two pairs of units, the second 213 m up the approach', () => {
    const units = parseFieldObjects('21 50.0000 8.0000 1 0.00 3.00 36 VASI');
    expect(units.map((unit) => unit.kind)).toEqual(['papi', 'papi', 'papi', 'papi']);
    // Facing north: the far bar is north of the near one.
    expect(((units[2]?.latitude ?? 0) - (units[0]?.latitude ?? 0)) * 111_320).toBeCloseTo(213, 0);
  });

  it('reads a runway guard light where it stands', () => {
    expect(parseFieldObjects('21 50 8 6 90 0 09 WIGWAG')).toEqual([
      { kind: 'runwayGuard', latitude: 50, longitude: 8, heading: 90 },
    ]);
  });

  it('leaves out lighting codes it does not know', () => {
    expect(parseFieldObjects('21 50 8 9 90 3 09 OTHER')).toEqual([]);
  });
});

describe('navaidFieldObjects', () => {
  it('faces a localizer down its approach and leaves markers and DMEs out', () => {
    const aid = (type: Navaid['type'], bearing?: number) =>
      ({ type, latitude: 50, longitude: 8, bearing }) as Navaid;
    const found = navaidFieldObjects([aid('ILS', 249), aid('VOR-DME'), aid('DME'), aid('OM', 249)]);
    expect(found.map((item) => [item.kind, item.heading])).toEqual([
      ['localizer', 249],
      ['vor', 0],
    ]);
  });
});

describe('windsock', () => {
  const last = WINDSOCK_LIFTS.length - 1;

  it('hangs still in calm air', () => {
    for (const timeS of [0, 1.3, 7.7]) {
      expect(windsockLiftIndex(0, timeS)).toBe(0);
      expect(windsockSwing(0, timeS)).toBe(0);
    }
  });

  it('stands straight out from 15 knots and half way at half that', () => {
    expect(windsockLiftIndex(15, 0)).toBe(last);
    expect(windsockLiftIndex(40, 0)).toBe(last);
    expect(windsockLiftIndex(7.5, 0)).toBe(last / 2);
  });

  it('flutters a step either way at most and swings a few degrees', () => {
    const seen = new Set<number>();
    for (let timeS = 0; timeS < 20; timeS += 0.07) {
      seen.add(windsockLiftIndex(7.5, timeS));
      expect(Math.abs(windsockSwing(7.5, timeS))).toBeLessThanOrEqual(6);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([last / 2 - 1, last / 2, last / 2 + 1]);
  });
});

describe('windForSocks', () => {
  it('reads direction and speed, metres a second as knots', () => {
    expect(windForSocks({ degrees: 310, speed: 15, unit: 'KT' })).toEqual({
      from: 310,
      speedKt: 15,
    });
    expect(windForSocks({ degrees: 90, speed: 5, unit: 'MPS' })?.speedKt).toBeCloseTo(9.72, 2);
    expect(windForSocks({ speed: 18.52, unit: 'KM/H' })).toEqual({ from: 0, speedKt: 10 });
  });

  it('has no wind for a report without one', () => {
    expect(windForSocks(null)).toBeNull();
  });
});

// A runway 3,000 m long running north from 50 N 8 E: end 18 at the north, 36 at the south.
const runway = (surface: number, south: string, north: string): string =>
  `100 45.00 ${surface} 0 0.25 1 3 0 36 50.00000000 8.00000000 ${south} 18 50.02694936 8.00000000 ${north}`;

describe('parseApproachLights', () => {
  it('stands an ALSF bar every 100 ft before the threshold, facing the landing', () => {
    const bars = parseApproachLights(runway(1, '0 0 3 1 0 0', '0 0 3 0 0 0'));
    expect(bars).toHaveLength(24);
    expect(bars.every((bar) => bar.kind === 'approachBar' && bar.heading === 0)).toBe(true);
    // South of the southern end, the first 30.48 m out.
    expect((50 - (bars[0]?.latitude ?? 0)) * 111_320).toBeCloseTo(30.48, 1);
    expect((50 - (bars[23]?.latitude ?? 0)) * 111_320).toBeCloseTo(731.5, 0);
  });

  it('gives a MALSR seven bars then five flashers, and the other end its own heading', () => {
    const lights = parseApproachLights(runway(1, '0 0 3 0 0 0', '0 0 3 8 0 0'));
    expect(lights.filter((light) => light.kind === 'approachBar')).toHaveLength(7);
    expect(lights.filter((light) => light.kind === 'approachFlasher')).toHaveLength(5);
    expect(lights.every((light) => light.heading === 180 && light.latitude > 50.0269)).toBe(true);
  });

  it('leaves out the lights a displaced threshold puts on the pavement', () => {
    // Displaced 100 m: the bars at 30, 61 and 91 m are set in the runway.
    expect(parseApproachLights(runway(1, '100 0 3 1 0 0', '0 0 3 0 0 0'))).toHaveLength(21);
  });

  it('has nothing for an end without approach lights', () => {
    expect(parseApproachLights(runway(1, '0 0 3 0 0 0', '0 0 3 0 0 0'))).toEqual([]);
  });
});

describe('isNearOnly', () => {
  it('keeps approach bars and guard lights for close by, a windsock for every distance', () => {
    expect(isNearOnly('approachBar')).toBe(true);
    expect(isNearOnly('calvertTwo')).toBe(true);
    expect(isNearOnly('runwayGuard')).toBe(true);
    expect(isNearOnly('windsock')).toBe(false);
    expect(isNearOnly('papi')).toBe(false);
  });
});
