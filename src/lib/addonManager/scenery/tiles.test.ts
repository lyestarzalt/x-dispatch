import { describe, expect, it } from 'vitest';
import { testPack } from './packFixture';
import { packTiles, tileAt, tileCorner, tileFolder, tileNeighbourhood, tileOfDsf } from './tiles';

describe('scenery tiles', () => {
  it('names the tile of a position by its south-west corner', () => {
    expect(tileAt(47.45, 8.55)).toBe('+47+008');
    expect(tileAt(-33.9, 151.2)).toBe('-34+151');
    expect(tileAt(40.6, -73.8)).toBe('+40-074');
    expect(tileAt(-0.5, -0.5)).toBe('-01-001');
  });

  it('reads a tile from a DSF file name and nothing else', () => {
    expect(tileOfDsf('+47+008.dsf')).toBe('+47+008');
    expect(tileOfDsf('readme.txt')).toBeNull();
    expect(tileCorner('+47+008')).toEqual({ latitude: 47, longitude: 8 });
    expect(tileCorner('nope')).toBeNull();
  });

  it('lists a pack tiles once each', () => {
    expect(packTiles(testPack('A', { tiles: ['+47+008', '+47+008', '+46+008'] }))).toEqual([
      '+47+008',
      '+46+008',
    ]);
  });

  it('wraps the neighbourhood across the antimeridian', () => {
    const around = tileNeighbourhood('+10+179');
    expect(around).toHaveLength(9);
    expect(around).toContain('+10-180');
    expect(around).toContain('+11+178');
  });
});

describe('tileFolder', () => {
  it('is the ten-degree square holding the tile', () => {
    expect(tileFolder('+43+005')).toBe('+40+000');
    expect(tileFolder('+51-001')).toBe('+50-010');
    expect(tileFolder('+40-074')).toBe('+40-080');
    expect(tileFolder('-34+151')).toBe('-40+150');
    expect(tileFolder('-05-040')).toBe('-10-040');
  });

  it('is null for a malformed name', () => {
    expect(tileFolder('43+005')).toBeNull();
  });
});
