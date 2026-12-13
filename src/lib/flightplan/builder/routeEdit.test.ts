import { describe, expect, it } from 'vitest';
import {
  type RouteWaypoint,
  alignRouteTokens,
  appendToRoute,
  coordinateToken,
  insertIntoRoute,
  nearestLeg,
  removeFromRoute,
} from './routeEdit';
import { lexRoute } from './routeTokens';

/** Fixes along the equator, one degree apart: A at 1°E, B at 2°E and so on. */
const wp = (id: string, lon: number, via = 'DRCT'): RouteWaypoint => ({
  id,
  via,
  latitude: 0,
  longitude: lon,
});
// "AAA L1 DDD EEE M2 GGG": BBB and CCC are inside L1, FFF inside M2.
const enroute = [
  wp('AAA', 1),
  wp('BBB', 2, 'L1'),
  wp('CCC', 3, 'L1'),
  wp('DDD', 4, 'L1'),
  wp('EEE', 5),
  wp('FFF', 6, 'M2'),
  wp('GGG', 7, 'M2'),
];
const route = 'AAA L1 DDD EEE M2 GGG';
const departure = { latitude: 0, longitude: 0 };
const arrival = { latitude: 0, longitude: 8 };

describe('coordinateToken', () => {
  it('is a token the route lexer reads back as the same place', () => {
    const token = coordinateToken({ latitude: 51.47123456, longitude: -0.4543219 });
    expect(token).toBe('51.4712/-0.4543');
    expect(lexRoute(token)[0]).toMatchObject({
      kind: 'latlon',
      latLon: { latitude: 51.4712, longitude: -0.4543 },
    });
  });
});

describe('alignRouteTokens', () => {
  it('pairs each fix token with its waypoint and leaves airways unpaired', () => {
    expect(alignRouteTokens(route, enroute).named).toEqual([0, -1, 3, 4, -1, 6]);
  });

  it('reads a fix through its speed and level note', () => {
    expect(alignRouteTokens('AAA L1 DDD/N0450F360 EEE', enroute).named).toEqual([0, -1, 3, 4]);
  });
});

describe('nearestLeg', () => {
  const places = enroute.map(({ latitude, longitude }) => ({ latitude, longitude }));

  it('is the leg the point lengthens least', () => {
    expect(nearestLeg(departure, places, arrival, { latitude: 0.2, longitude: 4.5 })).toBe(4);
    expect(nearestLeg(departure, places, arrival, { latitude: -0.3, longitude: 0.4 })).toBe(0);
    expect(nearestLeg(departure, places, arrival, { latitude: 0.1, longitude: 7.6 })).toBe(7);
  });

  it('is the only leg of a direct route', () => {
    expect(nearestLeg(departure, [], arrival, { latitude: 1, longitude: 4 })).toBe(0);
  });
});

describe('insertIntoRoute', () => {
  it('puts the point before the fix a direct leg ends at', () => {
    expect(insertIntoRoute(route, enroute, 4, 'XXX')).toBe('AAA L1 DDD XXX EEE M2 GGG');
  });

  it('puts it first on the leg from the departure and last on the leg into the arrival', () => {
    expect(insertIntoRoute(route, enroute, 0, 'XXX')).toBe('XXX AAA L1 DDD EEE M2 GGG');
    expect(insertIntoRoute(route, enroute, 7, 'XXX')).toBe('AAA L1 DDD EEE M2 GGG XXX');
    expect(insertIntoRoute('', [], 0, 'XXX')).toBe('XXX');
  });

  it('splits an airway around a leg in its middle', () => {
    expect(insertIntoRoute(route, enroute, 2, 'XXX')).toBe('AAA L1 BBB XXX CCC L1 DDD EEE M2 GGG');
  });

  it('keeps no airway on the side where the leg touches its end', () => {
    expect(insertIntoRoute(route, enroute, 1, 'XXX')).toBe('AAA XXX BBB L1 DDD EEE M2 GGG');
    expect(insertIntoRoute(route, enroute, 3, 'XXX')).toBe('AAA L1 CCC XXX DDD EEE M2 GGG');
    expect(insertIntoRoute(route, enroute, 6, 'XXX')).toBe('AAA L1 DDD EEE M2 FFF XXX GGG');
  });

  it('gives null when the text does not name the fixes of the leg', () => {
    expect(insertIntoRoute('AAA EEE', enroute, 2, 'XXX')).toBeNull();
  });
});

describe('removeFromRoute', () => {
  it('takes out a fix flown direct', () => {
    const direct = [wp('AAA', 1), wp('BBB', 2), wp('CCC', 3)];
    expect(removeFromRoute('AAA BBB CCC', direct, 1)).toBe('AAA CCC');
    expect(removeFromRoute('AAA BBB CCC', direct, 0)).toBe('BBB CCC');
    expect(removeFromRoute('AAA BBB/N0450F360 CCC', direct, 1)).toBe('AAA CCC');
  });

  it('takes a fix out of the middle of an airway and keeps the airway on both sides', () => {
    const long = [
      wp('AAA', 1),
      wp('BBB', 2, 'L1'),
      wp('CCC', 3, 'L1'),
      wp('DDD', 4, 'L1'),
      wp('EEE', 5, 'L1'),
    ];
    expect(removeFromRoute('AAA L1 EEE', long, 2)).toBe('AAA L1 BBB DDD L1 EEE');
  });

  it('ends the airway one fix earlier when its exit goes', () => {
    expect(removeFromRoute(route, enroute, 3)).toBe('AAA L1 CCC EEE M2 GGG');
  });

  it('starts the airway one fix later when its entry goes', () => {
    expect(removeFromRoute(route, enroute, 4)).toBe('AAA L1 DDD FFF M2 GGG');
    expect(removeFromRoute(route, enroute, 0)).toBe('BBB L1 DDD EEE M2 GGG');
  });

  it('drops the airway when only one of its fixes is left', () => {
    const short = [wp('AAA', 1), wp('BBB', 2, 'L1'), wp('CCC', 3)];
    expect(removeFromRoute('AAA L1 BBB CCC', short, 1)).toBe('AAA CCC');
    expect(removeFromRoute('AAA L1 BBB CCC', short, 0)).toBe('BBB CCC');
  });

  it('gives null for a waypoint the text does not name', () => {
    expect(removeFromRoute('AAA EEE', enroute, 2)).toBeNull();
    expect(removeFromRoute(route, enroute, 12)).toBeNull();
  });
});

describe('appendToRoute', () => {
  it('adds the point at the end', () => {
    expect(appendToRoute('AAA BBB ', 'CCC')).toBe('AAA BBB CCC');
    expect(appendToRoute('', 'CCC')).toBe('CCC');
  });
});
