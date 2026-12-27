import { describe, expect, it } from 'vitest';
import { shouldOfferRestore } from '../profiles/launchChoice';
import { flightScenery } from './flightSelection';
import { testPack } from './packFixture';

describe('flightScenery', () => {
  const entries = [
    testPack('LSZH', { icaos: ['LSZH'], tiles: ['+47+008'], enabled: false }),
    testPack('KJFK', { icaos: ['KJFK'], tiles: ['+40-074'] }),
    testPack('EDDF', { icaos: ['EDDF'], tiles: ['+50+008'], enabled: false }),
  ];
  const plan = {
    departure: { icao: 'LSZH' },
    arrival: { icao: 'LFPG' },
    alternate: { icao: 'EDDF', latitude: 50.03, longitude: 8.57 },
    waypoints: [
      { latitude: 47.46, longitude: 8.55 },
      { latitude: Number.NaN, longitude: 0 },
      { latitude: 49.01, longitude: 2.55 },
    ],
  };

  it('builds a scenery-only setup from the plan, alternate included', () => {
    const result = flightScenery(entries, plan);
    expect(result?.selection).toEqual({ enable: ['LSZH', 'EDDF'], disable: ['KJFK'], needed: 2 });
    expect(result?.setup).toEqual({
      scenery: ['KJFK'],
      plugins: null,
      scripts: null,
      aircraft: null,
    });
  });

  it('gives nothing without a plan or without a placed point', () => {
    expect(flightScenery(entries, null)).toBeNull();
    expect(flightScenery(entries, { ...plan, alternate: null, waypoints: [] })).toBeNull();
  });
});

describe('shouldOfferRestore', () => {
  it('offers only when X-Plane has just stopped and a setup is kept', () => {
    expect(shouldOfferRestore(true, false, true)).toBe(true);
    expect(shouldOfferRestore(true, false, false)).toBe(false);
    expect(shouldOfferRestore(false, false, true)).toBe(false);
    expect(shouldOfferRestore(true, true, true)).toBe(false);
  });
});
