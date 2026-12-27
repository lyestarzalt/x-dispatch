import { describe, expect, it } from 'vitest';
import { type FixturePlane, airportFilter, buildDsf, pool } from './dsfFixture';
import { parseDsfPlacements } from './placements';

const lon = (values: number[], encoding: FixturePlane['encoding'] = 0): FixturePlane => ({
  values,
  multiplier: 1,
  offset: 5,
  encoding,
});
const lat = (values: number[], encoding: FixturePlane['encoding'] = 0): FixturePlane => ({
  values,
  multiplier: 1,
  offset: 43,
  encoding,
});
const heading = (values: number[]): FixturePlane => ({
  values,
  multiplier: 360,
  offset: 0,
  encoding: 0,
});
/** A plane that holds its numbers as they are (a facade's wall choice). */
const plain = (values: number[]): FixturePlane => ({
  values,
  multiplier: 0,
  offset: 0,
  encoding: 2,
});

describe('parseDsfPlacements', () => {
  it('reads objects with their position, heading and airport', () => {
    const tile = buildDsf({
      properties: [
        ['sim/west', '5'],
        ['sim/filter/aptid', 'LFML'],
        ['sim/filter/aptid', 'LFMA'],
      ],
      objects: ['lib/airport/hangars/a.obj', 'lib/airport/hangars/b.obj'],
      pools: [pool([lon([5.25, 5.5, 5.75]), lat([43.25, 43.5, 43.75]), heading([90, 180, 270])])],
      commands: [
        ...[1, 0, 0], // pool 0
        ...airportFilter(1),
        ...[3, 1], // definition 1
        ...[7, 2, 0], // object at index 2
        ...airportFilter(0),
        ...[3, 0],
        ...[8, 0, 0, 2, 0], // objects 0 and 1
        ...airportFilter(-1),
        ...[7, 0, 0],
      ],
    });
    const placements = parseDsfPlacements(tile);
    expect(placements?.objectNames).toEqual([
      'lib/airport/hangars/a.obj',
      'lib/airport/hangars/b.obj',
    ]);
    const objects = placements?.objects ?? [];
    expect(objects.map((o) => [o.definition, o.airport])).toEqual([
      [1, 'LFMA'],
      [0, 'LFML'],
      [0, 'LFML'],
      [0, null],
    ]);
    expect(objects[0]?.longitude).toBeCloseTo(5.75, 4);
    expect(objects[0]?.latitude).toBeCloseTo(43.75, 4);
    expect(objects[0]?.heading).toBeCloseTo(270, 1);
    expect(objects[1]?.longitude).toBeCloseTo(5.25, 4);
    expect(objects[2]?.heading).toBeCloseTo(180, 1);
  });

  it.each([0, 1, 2, 3] as const)('decodes a pool stored with encoding %i', (encoding) => {
    const longitudes = [5.1, 5.1, 5.1, 5.4, 5.2, 5.9];
    const tile = buildDsf({
      objects: ['a.obj'],
      pools: [
        pool([
          lon(longitudes, encoding),
          lat([43.5, 43.5, 43.5, 43.5, 43.5, 43.5], encoding),
          heading([0, 0, 0, 0, 0, 0]),
        ]),
      ],
      commands: [1, 0, 0, 3, 0, 8, 0, 0, 6, 0],
    });
    const objects = parseDsfPlacements(tile)?.objects ?? [];
    expect(objects).toHaveLength(6);
    objects.forEach((object, index) => {
      expect(object.longitude).toBeCloseTo(longitudes[index] ?? 0, 4);
      expect(object.latitude).toBeCloseTo(43.5, 4);
    });
  });

  it('reads a facade: its height, outline and the wall each corner starts', () => {
    const tile = buildDsf({
      properties: [['sim/filter/aptid', 'LFML']],
      polygons: ['lib/airport/Modern_Airports/Terminal_kit/term_building_Tall_01.fac'],
      pools: [
        pool([lon([5.2, 5.3, 5.3, 5.2]), lat([43.4, 43.4, 43.5, 43.5]), plain([2, 2, 0, 1])]),
      ],
      commands: [
        ...[1, 0, 0],
        ...airportFilter(0),
        ...[3, 0],
        ...[13, 24, 0, 0, 0, 4, 0], // polygon range, param 24, corners 0 to 3
        ...[12, 6, 0, 3, 0, 0, 1, 0, 2, 0], // polygon, param 6, three listed corners
      ],
    });
    const polygons = parseDsfPlacements(tile)?.polygons ?? [];
    expect(polygons.map((p) => [p.param, p.airport, p.windings[0]?.length])).toEqual([
      [24, 'LFML', 4],
      [6, 'LFML', 3],
    ]);
    const corner = polygons[0]?.windings[0]?.[3] ?? [];
    expect(corner[0]).toBeCloseTo(5.2, 4);
    expect(corner[1]).toBeCloseTo(43.5, 4);
    expect(corner[2]).toBe(1);
  });

  it('splits a nested polygon into its outline and holes', () => {
    const tile = buildDsf({
      polygons: ['a.pol'],
      pools: [
        pool([lon([5.1, 5.2, 5.3, 5.4, 5.5, 5.6]), lat([43.1, 43.2, 43.3, 43.4, 43.5, 43.6])]),
      ],
      commands: [
        ...[1, 0, 0, 3, 0],
        ...[15, 0, 0, 2, 0, 0, 4, 0, 6, 0], // nested range: corners 0-3, then 4-5
        ...[14, 0, 0, 2, 3, 0, 0, 1, 0, 2, 0, 2, 4, 0, 5, 0], // nested, listed
      ],
    });
    const polygons = parseDsfPlacements(tile)?.polygons ?? [];
    expect(polygons.map((p) => p.windings.map((w) => w.length))).toEqual([
      [4, 2],
      [3, 2],
    ]);
  });

  it('steps over the terrain mesh and the road network', () => {
    const tile = buildDsf({
      objects: ['a.obj'],
      pools: [pool([lon([5.5]), lat([43.5]), heading([45])])],
      commands: [
        ...[1, 0, 0, 3, 0],
        ...[2, 0, 0, 0, 0], // junction offset
        ...[6, 3], // road subtype
        ...[9, 2, 0, 0, 1, 0], // network chain
        ...[10, 0, 0, 1, 0],
        ...[11, 1, 0, 0, 0, 0],
        16, // terrain patch
        ...[17, 1],
        ...[18, 1, 0, 0, 0, 0, 0, 0, 0, 0],
        ...[23, 3, 0, 0, 0, 0, 0, 0],
        ...[24, 1, 0, 0, 0, 0],
        ...[25, 0, 0, 3, 0],
        ...[26, 1, 0, 0],
        ...[27, 1, 0, 0, 0, 0],
        ...[28, 0, 0, 3, 0],
        ...[29, 1, 0, 0],
        ...[30, 1, 0, 0, 0, 0],
        ...[31, 0, 0, 3, 0],
        ...[33, 2, 0, 9, 9], // a comment that is not an airport switch
        ...[7, 0, 0],
      ],
    });
    const objects = parseDsfPlacements(tile)?.objects ?? [];
    expect(objects).toHaveLength(1);
    expect(objects[0]?.heading).toBeCloseTo(45, 1);
  });

  it('gives nothing for a command it does not know, or one cut short', () => {
    const pools = [pool([lon([5.5]), lat([43.5]), heading([45])])];
    expect(
      parseDsfPlacements(buildDsf({ objects: ['a.obj'], pools, commands: [1, 0, 0, 99] }))
    ).toBeNull();
    expect(
      parseDsfPlacements(buildDsf({ objects: ['a.obj'], pools, commands: [1, 0, 0, 7, 0] }))
    ).toBeNull();
  });

  it('rejects what is not a DSF', () => {
    expect(
      parseDsfPlacements(Buffer.from('7z not a dsf, long enough to hold a header'))
    ).toBeNull();
    expect(parseDsfPlacements(Buffer.alloc(4))).toBeNull();
  });

  it('leaves out an object whose pool has no heading or whose index is past the pool', () => {
    const tile = buildDsf({
      objects: ['a.obj'],
      pools: [pool([lon([5.5]), lat([43.5])]), pool([lon([5.5]), lat([43.5]), heading([10])])],
      commands: [1, 0, 0, 3, 0, 7, 0, 0, 1, 1, 0, 7, 5, 0, 7, 0, 0],
    });
    expect(parseDsfPlacements(tile)?.objects).toHaveLength(1);
  });
});
