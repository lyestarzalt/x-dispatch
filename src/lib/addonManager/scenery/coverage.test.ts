import { describe, expect, it } from 'vitest';
import { SceneryPriority } from '../core/types';
import { coverageBounds, coverageGeoJSON, coverageTiles } from './coverage';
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
