import { describe, expect, it } from 'vitest';
import type { ParsedAirport } from '@/types/apt';
import {
  type BuildingsArea,
  airportBuildingsArea,
  basemapFilter,
  canLeaveBuildingsOut,
  leavesBuildingsOut,
  withoutBuildingsIn,
} from './basemapBuildings';

/** A box around Dubai's Concourse B. */
const AREA: BuildingsArea = {
  type: 'Polygon',
  coordinates: [
    [
      [55.35, 25.24],
      [55.38, 25.24],
      [55.38, 25.26],
      [55.35, 25.26],
      [55.35, 25.24],
    ],
  ],
};
/** The filter of the `building-3d` layer in the "Light + 3D" basemap. */
const LIBERTY = ['!', ['has', 'hide_3d']];

describe('withoutBuildingsIn', () => {
  it("keeps the basemap's own filter and leaves out what touches the airport", () => {
    const filter = withoutBuildingsIn(LIBERTY, AREA);
    expect(filter).toEqual(['all', LIBERTY, ['>', ['distance', AREA], 0]]);
    expect(leavesBuildingsOut(filter)).toBe(true);
    expect(basemapFilter(filter)).toEqual(LIBERTY);
  });

  it('does not stack when the airport changes', () => {
    const other: BuildingsArea = {
      ...AREA,
      coordinates: [
        [
          [7.2, 43.6],
          [7.3, 43.6],
          [7.3, 43.7],
          [7.2, 43.6],
        ],
      ],
    };
    const filter = withoutBuildingsIn(withoutBuildingsIn(LIBERTY, AREA), other);
    expect(filter).toEqual(['all', LIBERTY, ['>', ['distance', other], 0]]);
  });

  it('works on a layer the basemap gave no filter, and gives none back', () => {
    const filter = withoutBuildingsIn(undefined, AREA);
    expect(filter).toEqual(['all', true, ['>', ['distance', AREA], 0]]);
    expect(basemapFilter(filter)).toBeUndefined();
  });

  it("does not take a basemap's own filter for one of these", () => {
    expect(leavesBuildingsOut(LIBERTY)).toBe(false);
    expect(leavesBuildingsOut(['all', ['has', 'a'], ['>', ['get', 'height'], 0]])).toBe(false);
    expect(basemapFilter(LIBERTY)).toEqual(LIBERTY);
  });
});

describe('airportBuildingsArea', () => {
  const runway = (a: [number, number], b: [number, number]) => ({
    ends: [
      { longitude: a[0], latitude: a[1] },
      { longitude: b[0], latitude: b[1] },
    ],
  });
  const airport = (part: object) =>
    ({ boundaries: [], runways: [], ...part }) as unknown as ParsedAirport;

  it("is the airport's boundary where apt.dat gives one", () => {
    const ring: [number, number][] = [
      [55.34, 25.23],
      [55.4, 25.23],
      [55.4, 25.27],
      [55.34, 25.23],
    ];
    const area = airportBuildingsArea(
      airport({
        boundaries: [{ paths: [{ coordinates: ring }] }],
        runways: [runway([0, 0], [1, 1])],
      })
    );
    expect(area).toEqual({ type: 'MultiPolygon', coordinates: [[ring]] });
  });

  it('is the box around the runways without a boundary', () => {
    const area = airportBuildingsArea(
      airport({
        runways: [runway([55.34, 25.26], [55.38, 25.24]), runway([55.35, 25.27], [55.39, 25.25])],
      })
    );
    expect(area?.type).toBe('Polygon');
    expect(area?.coordinates[0]).toEqual([
      [55.34, 25.24],
      [55.39, 25.24],
      [55.39, 25.27],
      [55.34, 25.27],
      [55.34, 25.24],
    ]);
  });

  it('is nothing for an airport with neither', () => {
    expect(airportBuildingsArea(airport({}))).toBeNull();
  });
});

describe('canLeaveBuildingsOut', () => {
  it('takes a layer with no filter and one written as an expression', () => {
    expect(canLeaveBuildingsOut(undefined)).toBe(true);
    expect(canLeaveBuildingsOut(LIBERTY)).toBe(true);
    expect(canLeaveBuildingsOut(withoutBuildingsIn(LIBERTY, AREA))).toBe(true);
  });

  it('leaves alone a filter in the older syntax, which would then match nothing', () => {
    const older: unknown[] = [
      ['==', 'class', 'building'],
      ['in', 'class', 'a', 'b'],
      ['!in', 'class', 'a'],
      ['!has', 'height'],
      ['all', ['==', 'class', 'building'], ['has', 'height']],
      ['none', ['==', 'class', 'a']],
      ['>', 'height', 5],
    ];
    for (const filter of older) {
      expect(canLeaveBuildingsOut(filter), JSON.stringify(filter)).toBe(false);
    }
    const expressions: unknown[] = [
      ['==', ['get', 'class'], 'building'],
      ['in', ['get', 'class'], ['literal', ['a', 'b']]],
      ['has', 'height'],
      ['all', ['has', 'height'], ['>', ['get', 'height'], 5]],
      true,
    ];
    for (const filter of expressions) {
      expect(canLeaveBuildingsOut(filter), JSON.stringify(filter)).toBe(true);
    }
  });
});
