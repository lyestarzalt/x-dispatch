import { describe, expect, it } from 'vitest';
import { sceneryFor, sceneryOffAfter, selectForFlight, tilesAlongRoute } from './flightSelection';
import { testPack } from './packFixture';

// LSZH (47.46N 8.55E) to LFPG (49.01N 2.55E)
const route = [
  { latitude: 47.46, longitude: 8.55 },
  { latitude: 49.01, longitude: 2.55 },
];

describe('tilesAlongRoute', () => {
  it('covers both ends, the tiles between and one tile either side', () => {
    const tiles = tilesAlongRoute(route);
    expect(tiles.has('+47+008')).toBe(true);
    expect(tiles.has('+49+002')).toBe(true);
    expect(tiles.has('+48+005')).toBe(true);
    expect(tiles.has('+46+009')).toBe(true);
    expect(tiles.has('+40-074')).toBe(false);
  });
});

describe('selectForFlight', () => {
  const entries = [
    testPack('LSZH', { icaos: ['LSZH'], tiles: ['+47+008'], enabled: false }),
    testPack('Ortho France', { tiles: ['+48+004'] }),
    testPack('KJFK', { icaos: ['KJFK'], tiles: ['+40-074'] }),
    testPack('KLAX off', { icaos: ['KLAX'], tiles: ['+33-119'], enabled: false }),
    testPack('Alternate', { icaos: ['EDDF'], tiles: ['+50+008'] }),
    testPack('Library'),
  ];

  it('enables what the route needs, disables the rest, leaves libraries alone', () => {
    const selection = selectForFlight(entries, tilesAlongRoute(route), ['LSZH', 'LFPG', 'eddf']);
    expect(selection).toEqual({ enable: ['LSZH'], disable: ['KJFK'], needed: 3 });
    expect(sceneryOffAfter(entries, selection)).toEqual(['KJFK', 'KLAX off']);
  });
});

describe('sceneryFor', () => {
  it('leaves on only the packs of the picked tiles and touches no other add-on', () => {
    const entries = [
      testPack('Alps', { tiles: ['+47+008'], enabled: false }),
      testPack('Florida', { tiles: ['+25-081'] }),
      testPack('Library'),
    ];
    const { selection, setup } = sceneryFor(entries, new Set(['+47+008']));
    expect(selection).toEqual({ enable: ['Alps'], disable: ['Florida'], needed: 1 });
    expect(setup).toEqual({ scenery: ['Florida'], plugins: null, scripts: null, aircraft: null });
  });
});
