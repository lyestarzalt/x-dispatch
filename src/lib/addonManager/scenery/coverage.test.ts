import { describe, expect, it } from 'vitest';
import { SceneryPriority } from '../core/types';
import {
  coverageBounds,
  coverageGeoJSON,
  coverageTiles,
  packAirportsGeoJSON,
  tilesGeoJSON,
} from './coverage';
import { testPack } from './packFixture';

const entries = [
  testPack('Ortho A', { priority: SceneryPriority.Mesh, tiles: ['+47+008', '+47+009'] }),
  testPack('Ortho B', { priority: SceneryPriority.Mesh, tiles: ['+47+008'] }),
  testPack('LSZH', { tiles: ['+47+008'] }),
  testPack('Overlay off', {
    priority: SceneryPriority.Overlay,
    tiles: ['+10+010'],
    enabled: false,
  }),
];

describe('coverageTiles', () => {
  it('marks a tile two enabled mesh packs ship, coloured by the heaviest kind', () => {
    const tile = coverageTiles(entries).find((t) => t.tile === '+47+008');
    expect(tile).toEqual({
      tile: '+47+008',
      kind: 'mesh',
      packs: ['Ortho A', 'Ortho B', 'LSZH'],
      overlap: true,
      allOff: false,
    });
  });

  it('does not call it an overlap when one of the two is off', () => {
    const off = entries.map((e) => (e.folderName === 'Ortho B' ? { ...e, enabled: false } : e));
    expect(coverageTiles(off).find((t) => t.tile === '+47+008')?.overlap).toBe(false);
  });

  it('flags a tile whose packs are all off, and can show one pack alone', () => {
    expect(coverageTiles(entries).find((t) => t.tile === '+10+010')?.allOff).toBe(true);
    expect(coverageTiles(entries, undefined, 'LSZH').map((t) => t.tile)).toEqual(['+47+008']);
  });

  it('draws the pack under the tier the pilot filed it', () => {
    const tiles = coverageTiles([entries[2]!], () => SceneryPriority.Overlay);
    expect(tiles[0]?.kind).toBe('overlay');
  });
});

describe('coverage geometry', () => {
  it('makes one-degree squares and bounds around them', () => {
    const tiles = coverageTiles(entries);
    const square = coverageGeoJSON(tiles).features.find((f) => f.properties?.tile === '+47+009');
    expect(square?.geometry.coordinates[0]).toEqual([
      [9, 47],
      [10, 47],
      [10, 48],
      [9, 48],
      [9, 47],
    ]);
    expect(coverageBounds(tiles)).toEqual([8, 10, 11, 48]);
    expect(coverageBounds([])).toBeNull();
  });
});

describe('tilesGeoJSON', () => {
  it('draws one square per picked tile and skips a malformed name', () => {
    const collection = tilesGeoJSON(['+47+008', 'nonsense']);
    expect(collection.features).toHaveLength(1);
    expect(collection.features[0]?.properties).toEqual({ tile: '+47+008' });
    expect(collection.features[0]?.geometry.coordinates[0]).toEqual([
      [8, 47],
      [9, 47],
      [9, 48],
      [8, 48],
      [8, 47],
    ]);
  });
});

describe('packAirportsGeoJSON', () => {
  const airports = [
    { icao: 'LFMN', lat: 43.66, lon: 7.21 },
    { icao: 'LSZH', lat: 47.46, lon: 8.55 },
  ];

  it('places the airports the pack declares, whatever their case', () => {
    const collection = packAirportsGeoJSON(['lfmn', 'XPRIV'], airports);
    expect(collection.features).toEqual([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [7.21, 43.66] },
        properties: { icao: 'LFMN' },
      },
    ]);
  });

  it('is empty for a pack without airports', () => {
    expect(packAirportsGeoJSON([], airports).features).toEqual([]);
  });
});
