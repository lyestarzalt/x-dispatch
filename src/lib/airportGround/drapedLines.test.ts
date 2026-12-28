import { describe, expect, it } from 'vitest';
import type { DsfPlacements } from '@/lib/parsers/dsf/placements';
import { drapedPath, linesFromPlacements, paintedLineCode } from './drapedLines';
import { isSignSheet, signsFromPlacements } from './drapedSigns';

describe('paintedLineCode', () => {
  it("reads the apt.dat line code from a library line's name", () => {
    expect(paintedLineCode('lib/airport/lines/1_single_taxi.lin')).toBe(1);
    expect(paintedLineCode('lib/airport/lines/22_road_edge_dash.lin')).toBe(22);
    expect(paintedLineCode('lib/airport/lines/74_road_edge_wide_b.lin')).toBe(74);
  });

  it('gives nothing for seams, drains and other lines that are not paint', () => {
    expect(paintedLineCode('lib/airport/ground/pavement_FX/seams/asphalt.lin')).toBeNull();
    expect(paintedLineCode('lib/airport/markings/roads/zebra_3m.lin')).toBeNull();
    expect(paintedLineCode('MisterX_Library/Airport/Taxilines/Old/Centerline.lin')).toBeNull();
  });
});

describe('drapedPath', () => {
  const corners = [
    [7.2, 43.66],
    [7.201, 43.66],
    [7.201, 43.661],
  ];

  it('keeps an open line corner for corner', () => {
    expect(drapedPath({ param: 0, windings: [corners] })).toEqual(corners);
  });

  it('closes a line whose parameter says so', () => {
    expect(drapedPath({ param: 1, windings: [corners] })).toEqual([...corners, corners[0]]);
  });

  it('rounds a corner that carries a control point', () => {
    const curved = [
      [7.2, 43.66, 7.2, 43.66],
      [7.201, 43.66, 7.2012, 43.6602],
      [7.201, 43.661, 7.201, 43.661],
    ];
    expect(drapedPath({ param: 0, windings: [curved] })?.length).toBeGreaterThan(5);
  });

  it('gives nothing for a single corner', () => {
    expect(drapedPath({ param: 0, windings: [corners.slice(0, 1)] })).toBeNull();
  });
});

const quad = [
  [7.2262164, 43.6713922, 0.5513, 0.751],
  [7.2262107, 43.6713879, 0.6245, 0.751],
  [7.2262198, 43.6713817, 0.6245, 0.999],
  [7.2262255, 43.6713855, 0.5513, 0.999],
];
const placements: DsfPlacements = {
  objectNames: [],
  objects: [],
  polygonNames: [
    'lib/airport/lines/1_single_taxi.lin',
    'lib/airport/ground/pavement_FX/drains/drain_3.lin',
    'lib/airport/markings/DrapedLocSigns.pol',
    'Orthophoto/LFMN_1.pol',
  ],
  polygons: [
    {
      definition: 0,
      param: 0,
      windings: [
        [
          [7.2, 43.66],
          [7.201, 43.66],
        ],
      ],
      airport: 'LFMN',
    },
    {
      definition: 1,
      param: 0,
      windings: [
        [
          [7.2, 43.66],
          [7.201, 43.66],
        ],
      ],
      airport: 'LFMN',
    },
    { definition: 2, param: 65535, windings: [quad], airport: 'LFMN' },
    { definition: 2, param: 65535, windings: [quad], airport: 'LFMN' },
    { definition: 3, param: 65535, windings: [quad], airport: 'LFMN' },
    { definition: 2, param: 65535, windings: [quad], airport: 'LFMC' },
  ],
};
const ofNice = (tagged: string | null) => tagged === 'LFMN';

describe('linesFromPlacements', () => {
  it('keeps the painted line with its code and leaves the drain out', () => {
    expect(linesFromPlacements(placements, ofNice)).toEqual([
      {
        name: 'lib/airport/lines/1_single_taxi.lin',
        painted_line_type: 1,
        lighting_line_type: 0,
        coordinates: [
          [7.2, 43.66],
          [7.201, 43.66],
        ],
      },
    ]);
  });
});

describe('signsFromPlacements', () => {
  it("knows X-Plane's sheets of painted signs and letters", () => {
    expect(isSignSheet('lib/airport/markings/DrapedLocSigns.pol')).toBe(true);
    expect(isSignSheet('lib/airport/signs/DrapedRwySigns.pol')).toBe(true);
    expect(isSignSheet('lib/airport/markings/draped_letters_white.pol')).toBe(true);
    expect(isSignSheet('lib/airport/markings/colored_area_red.pol')).toBe(false);
  });

  it("gathers the airport's pieces of a sheet into one mesh, two triangles a piece", () => {
    const signs = signsFromPlacements(placements, ofNice);
    expect(signs).toHaveLength(1);
    const [mesh] = signs;
    expect(mesh?.sheet).toBe('lib/airport/markings/DrapedLocSigns.pol');
    // Two pieces of four corners; the aerial photo and the other airport's piece are left out.
    expect(mesh?.corners).toHaveLength(16);
    expect([...(mesh?.corners.slice(0, 2) ?? [])]).toEqual([7.2262164, 43.6713922]);
    expect(mesh?.uvs[0]).toBeCloseTo(0.5513, 4);
    expect([...(mesh?.indices ?? [])]).toEqual([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  });
});
