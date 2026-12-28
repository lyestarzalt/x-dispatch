import { describe, expect, it } from 'vitest';
import type { DsfPlacements } from '@/lib/parsers/dsf/placements';
import { drapedOutline, groundFromPlacements, libraryLook } from './drapedGround';

describe('libraryLook', () => {
  it('gives a library asphalt the apt.dat code of its shade and look', () => {
    // apt.dat: 22 is the lightest plain asphalt, 25 the middle one, 37 the darkest.
    expect(libraryLook('lib/airport/ground/pavement/asphalt_L/plain.pol')).toEqual({
      kind: 'surface',
      surface: 22,
    });
    expect(libraryLook('lib/airport/ground/pavement/asphalt/plain.pol')).toEqual({
      kind: 'surface',
      surface: 25,
    });
    expect(libraryLook('lib/airport/ground/pavement/asphalt_D3/plain.pol')).toEqual({
      kind: 'surface',
      surface: 37,
    });
    // 27 is the seamed look of the third shade, which the library calls strips.
    expect(libraryLook('lib/airport/ground/pavement/asphalt_D/strips.pol')).toEqual({
      kind: 'surface',
      surface: 27,
    });
  });

  it('gives a library concrete its code, damaged and striped ones the nearest look', () => {
    expect(libraryLook('lib/airport/ground/pavement/concrete/new.pol')).toEqual({
      kind: 'surface',
      surface: 2,
    });
    expect(libraryLook('lib/airport/ground/pavement/concrete_L/dirty_strips.pol')).toEqual({
      kind: 'surface',
      surface: 51,
    });
    expect(libraryLook('lib/airport/ground/pavement/concrete_D/damaged.pol')).toEqual({
      kind: 'surface',
      surface: 57,
    });
  });

  it("reads X-Plane 10's pavement names, as Faro uses them", () => {
    expect(libraryLook('lib/airport/pavement/asphalt_3D.pol')).toEqual({
      kind: 'surface',
      surface: 33,
    });
    expect(libraryLook('lib/airport/pavement/concrete_1L.pol')).toEqual({
      kind: 'surface',
      surface: 50,
    });
  });

  it('reads grass, soil and water patches', () => {
    expect(libraryLook('lib/airport/ground/terrain_FX/lawn_tracks/area_2.pol')).toEqual({
      kind: 'surface',
      surface: 3,
    });
    expect(libraryLook('lib/airport/ground/terrain/soil_1.pol')).toEqual({
      kind: 'surface',
      surface: 4,
    });
    expect(libraryLook('lib/airport/ground/water/water_brown_1.pol')).toEqual({
      kind: 'surface',
      surface: 13,
    });
  });

  it('tells a hatched safety area from a solid painted one', () => {
    expect(libraryLook('lib/airport/lines/safety_area_red.pol')).toEqual({
      kind: 'paint',
      paint: 'red',
      hatched: true,
    });
    expect(libraryLook('lib/airport/markings/colored_area_green.pol')).toEqual({
      kind: 'paint',
      paint: 'green',
      hatched: false,
    });
  });

  it('leaves out painted signs, terrain patches and the flattening marker', () => {
    expect(libraryLook('lib/airport/markings/DrapedLocSigns.pol')).toBeNull();
    expect(libraryLook('lib/g10/terrain10/apt_tmp_wet.pol')).toBeNull();
    expect(libraryLook('::FLATTEN::.pol')).toBeNull();
  });
});

describe('drapedOutline', () => {
  const square = [
    [8, 47],
    [8.001, 47],
    [8.001, 47.001],
    [8, 47.001],
  ];

  /** A ring comes back closed: its first corner again at the end, as GeoJSON wants it. */
  const closed = (ring: number[][]) => [...ring, ring[0]];

  it('keeps a straight outline corner for corner', () => {
    expect(drapedOutline({ param: 0, windings: [square] })?.coordinates).toEqual(closed(square));
  });

  it('keeps holes apart from the outline', () => {
    const hole = [
      [8.0004, 47.0004],
      [8.0004, 47.0006],
      [8.0006, 47.0006],
      [8.0006, 47.0004],
    ];
    const outline = drapedOutline({ param: 0, windings: [square, hole] });
    expect(outline?.coordinates).toEqual(closed(square));
    expect(outline?.holes).toEqual([closed(hole)]);
  });

  it('rounds a corner that carries a control point', () => {
    const curved = [
      [8, 47, 8, 47],
      [8.001, 47, 8.0012, 47.0002],
      [8.001, 47.001, 8.001, 47.001],
      [8, 47.001, 8, 47.001],
    ];
    const outline = drapedOutline({ param: 0, windings: [curved] });
    // A straight square has four corners; the curve adds points between them.
    expect(outline?.coordinates.length).toBeGreaterThan(8);
    expect(outline?.coordinates[0]).toEqual([8, 47]);
  });

  it('reads the planes after the position as texture coordinates on a mapped polygon', () => {
    const mapped = square.map(([lon, lat], i) => [lon ?? 0, lat ?? 0, i % 2, i > 1 ? 1 : 0]);
    expect(drapedOutline({ param: 65535, windings: [mapped] })?.coordinates).toEqual(
      closed(square)
    );
  });

  it('gives nothing for fewer than three corners', () => {
    expect(drapedOutline({ param: 0, windings: [square.slice(0, 2)] })).toBeNull();
  });
});

describe('groundFromPlacements', () => {
  const ring = [
    [-7.97, 37.01],
    [-7.96, 37.01],
    [-7.96, 37.02],
  ];
  const placements: DsfPlacements = {
    objectNames: [],
    objects: [],
    polygonNames: [
      'lib/airport/pavement/asphalt_3D.pol',
      'lib/buildings/facades/industrial/warehouse_08_90x90.fac',
      'Orthophoto/LPFR_ORTO_1.pol',
      'Ground/apron.pol',
    ],
    polygons: [
      { definition: 0, param: 0, windings: [ring], airport: 'LPFR' },
      { definition: 1, param: 12, windings: [ring], airport: 'LPFR' },
      { definition: 2, param: 65535, windings: [ring.map((c) => [...c, 0, 0])], airport: 'LPFR' },
      { definition: 3, param: 90, windings: [ring], airport: 'LPFR' },
      { definition: 0, param: 0, windings: [ring], airport: 'LPPT' },
    ],
  };
  const ofAirport = (tagged: string | null) => tagged === 'LPFR';

  it("keeps the airport's pavement and leaves out facades, photos and other airports", () => {
    const ground = groundFromPlacements(placements, ofAirport);
    expect(ground).toEqual([
      { coordinates: [...ring, ring[0]], look: { kind: 'surface', surface: 33 } },
    ]);
  });

  it("asks for the look of a pack's own material", () => {
    const ground = groundFromPlacements(placements, ofAirport, (name) =>
      name === 'Ground/apron.pol' ? { kind: 'color', color: '#606468' } : null
    );
    expect(ground.map((g) => g.look)).toEqual([
      { kind: 'surface', surface: 33 },
      { kind: 'color', color: '#606468' },
    ]);
  });
});
