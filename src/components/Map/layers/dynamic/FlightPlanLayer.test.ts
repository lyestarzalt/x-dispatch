import { describe, expect, it, vi } from 'vitest';
import type { EnrichedFlightPlan, EnrichedWaypoint } from '@/types/fms';
import {
  addFlightPlanLayer,
  createLegLabelGeoJSON,
  createProcedureNameGeoJSON,
  flightPlanBounds,
  legLabelPlacement,
} from './FlightPlanLayer';
import { waypointBadgeId } from './routeStyle';

const wp = (over: Partial<EnrichedWaypoint>): EnrichedWaypoint => ({
  type: 11,
  id: 'FIX',
  via: 'DRCT',
  altitude: 0,
  latitude: 0,
  longitude: 0,
  found: true,
  ...over,
});

describe('createLegLabelGeoJSON', () => {
  it('labels each leg with its distance and magnetic course on a two-point line for along-leg placement', () => {
    const waypoints = [
      wp({ id: 'A', latitude: 40, longitude: -80 }),
      wp({ id: 'B', latitude: 40, longitude: -79 }),
      wp({ id: 'C', latitude: 41, longitude: -79 }),
    ];
    const { features } = createLegLabelGeoJSON(waypoints);
    expect(features).toHaveLength(2);
    // One point at the leg's midpoint (as drawn: a straight line in Mercator), rotated to lie
    // along it and kept upright - eastbound reads left to right, so no flip.
    expect(features[0]?.geometry.type).toBe('Point');
    const [lon, lat] = (features[0]?.geometry as GeoJSON.Point).coordinates;
    expect(lon).toBeCloseTo(-79.5, 6);
    expect(lat).toBeCloseTo(40, 6);
    expect(features[0]?.properties?.rotate).toBeCloseTo(0, 5);
    // Northbound (B->C) lies along the vertical: rotated -90 so the text runs up the line.
    expect(features[1]?.properties?.rotate).toBeCloseTo(-90, 5);
    // Unit suffixes come from i18n, which isn't loaded here; the numbers and shape are what matter.
    const label = String(features[0]?.properties?.label);
    expect(label).toMatch(/^46\.0 /); // ~45.9 NM at 40N
    expect(label).toMatch(/ 0\d\d°/); // eastbound, a bit south of 090 true once magnetic
  });

  // With one enroute colour, the airway name is what tells an airway leg from a direct one, and
  // zoomed in it was on no leg at all (GitHub #409).
  it('leads the zoomed-in label with the airway on an airway leg, and not on a direct one', () => {
    const waypoints = [
      wp({ id: 'SSOXS', latitude: 41.83, longitude: -70.76 }),
      wp({ id: 'BUZRD', via: 'Q167', latitude: 41.55, longitude: -70.99 }),
      wp({ id: 'ELSE', via: 'DRCT', latitude: 41.3, longitude: -71.4 }),
    ];
    const [onAirway, direct] = createLegLabelGeoJSON(waypoints).features;
    expect(onAirway?.properties?.detail).toBe(`Q167 ${onAirway?.properties?.label}`);
    expect(direct?.properties?.detail).toBe(direct?.properties?.label);
  });

  it('skips the leg from the approach runway to the airport when an approach is flown (no line is drawn there)', () => {
    const waypoints = [
      wp({ id: 'Z', latitude: 39.5, longitude: -80 }),
      wp({ id: 'A', latitude: 40, longitude: -80 }),
      wp({ id: 'RW36', via: 'I36', latitude: 40.5, longitude: -80 }),
      wp({ id: 'EHAM', via: 'ADES', latitude: 40.52, longitude: -80.01 }),
    ];
    const { features } = createLegLabelGeoJSON(waypoints, [
      { via: 'I36', kind: 'approach', path: [] },
    ]);
    // Only Z->A: A->RW36 is the approach's own leg, RW36->EHAM has no line at all.
    expect(features).toHaveLength(1);
  });

  it('leaves procedure legs to the procedure-name label and only tags enroute legs', () => {
    const waypoints = [
      wp({ id: 'EGLL', via: 'ADEP', latitude: 51.5, longitude: -0.4 }),
      wp({ id: 'S1', via: 'MODM1J', latitude: 51.6, longitude: -0.2 }),
      wp({ id: 'S2', via: 'MODM1J', latitude: 51.7, longitude: 0 }),
      wp({ id: 'E1', via: 'UL620', latitude: 52, longitude: 1 }),
      wp({ id: 'EHAM', via: 'ADES', latitude: 52.3, longitude: 4.7 }),
    ];
    const paths = [{ via: 'MODM1J', kind: 'sid' as const, path: [] }];
    const { features } = createLegLabelGeoJSON(waypoints, paths);
    // ADEP->S1 and S1->S2 belong to the SID; S2->E1 and E1->EHAM are enroute.
    expect(features).toHaveLength(2);
  });

  // DAAG BJA1A off runway 23: the 4 DME leg from ALR and the heading leg after it.
  it('writes the distance and course on each procedure leg, in a chip of the procedure colour', () => {
    const paths = [
      {
        via: 'BJA1A',
        kind: 'sid' as const,
        path: [],
        legLabels: [
          {
            from: { latitude: 36.691, longitude: 3.21548 },
            to: { latitude: 36.65104, longitude: 3.14893 },
            distanceNm: 4,
            courseTrue: 233,
          },
          {
            from: { latitude: 36.65934, longitude: 3.14805 },
            to: { latitude: 36.63505, longitude: 3.18774 },
            distanceNm: 2.4,
            courseTrue: null,
          },
          // A climb to an altitude: course only.
          {
            from: { latitude: 36.7, longitude: 3.3 },
            to: { latitude: 36.68, longitude: 3.27 },
            distanceNm: null,
            courseTrue: 233,
          },
          // Nothing to say: no chip.
          {
            from: { latitude: 36.7, longitude: 3.4 },
            to: { latitude: 36.68, longitude: 3.37 },
            distanceNm: null,
            courseTrue: null,
          },
        ],
      },
    ];
    const { features } = createLegLabelGeoJSON([], paths);
    expect(features).toHaveLength(3);
    const [dme, heading, climb] = features.map((f) => f.properties!);
    // Distance first, then the course (the unit text comes from the translations).
    expect(dme!.detail).toMatch(/^4\.0\b.*\d{3}°/);
    expect(dme!.chip).toBe('route-chip-sid');
    expect(dme!.showAirway).toBe(false);
    expect(heading!.detail).toMatch(/^2\.4\b/);
    expect(heading!.detail).not.toContain('°');
    expect(climb!.detail).toMatch(/^\d{3}°/);
    // South-west bound, so the text is turned upright and the arrow leads it.
    expect(dme!.arrow).toBe('back');
    expect(heading!.arrow).toBe('forward');
    // Each chip waits for the zoom at which its leg is as long as its text.
    expect(dme!.minZoom).toBeGreaterThan(5);
    expect(heading!.minZoom).toBeGreaterThanOrEqual(dme!.minZoom as number);
    // The chip sits at the middle of its leg.
    const [lon, lat] = (features[0]!.geometry as GeoJSON.Point).coordinates;
    expect(lat).toBeCloseTo((36.691 + 36.65104) / 2, 3);
    expect(lon).toBeCloseTo((3.21548 + 3.14893) / 2, 3);
  });

  it('writes each procedure name along its drawn path', () => {
    const paths = [
      {
        via: 'MODM1J',
        kind: 'sid' as const,
        path: [
          { latitude: 51.5, longitude: -0.4 },
          { latitude: 51.7, longitude: 0 },
        ],
      },
      { via: 'I36C', kind: 'approach' as const, path: [{ latitude: 52, longitude: 4 }] },
    ];
    // The chip goes on the longest straight stretch, here the second segment.
    const long = createProcedureNameGeoJSON([
      {
        via: 'MOLI2A',
        kind: 'star' as const,
        path: [
          { latitude: 52, longitude: 4 },
          { latitude: 52, longitude: 4.1 },
          { latitude: 52, longitude: 5.1 },
        ],
      },
    ]).features[0]!;
    expect((long.geometry as GeoJSON.Point).coordinates[0]).toBeCloseTo(4.6, 6);
    const { features } = createProcedureNameGeoJSON(paths);
    expect(features).toHaveLength(1); // a single point has no line to write along
    expect(features[0]?.properties).toMatchObject({
      name: 'MODM1J',
      kind: 'sid',
      chip: 'route-chip-sid',
    });
    expect(features[0]?.geometry.type).toBe('Point');
    expect(typeof features[0]?.properties?.rotate).toBe('number');
  });

  it('flips westbound and southbound leg text so it never reads upside down', () => {
    const west = createLegLabelGeoJSON([
      wp({ id: 'A', latitude: 40, longitude: -79 }),
      wp({ id: 'B', latitude: 40, longitude: -80 }),
    ]).features[0]!;
    expect(west.properties?.rotate).toBeCloseTo(0, 5);
    const south = createLegLabelGeoJSON([
      wp({ id: 'A', latitude: 41, longitude: -80 }),
      wp({ id: 'B', latitude: 40, longitude: -80 }),
    ]).features[0]!;
    expect(south.properties?.rotate).toBeCloseTo(-90, 5);
  });

  it('turns diagonal leg text by the angle the leg has on screen (Mercator), not a lat/lon ratio', () => {
    // At the equator a 1 x 1 degree step is a 45-degree line on screen.
    const ne = createLegLabelGeoJSON([
      wp({ id: 'A', latitude: 0, longitude: 0 }),
      wp({ id: 'B', latitude: 1, longitude: 1 }),
    ]).features[0]!;
    expect(ne.properties?.rotate).toBeCloseTo(-45, 1);
    // South-east (like MANOK -> RUSOS at 127 degrees) tilts the other way, text still upright.
    const se = createLegLabelGeoJSON([
      wp({ id: 'A', latitude: 1, longitude: 0 }),
      wp({ id: 'B', latitude: 0, longitude: 1 }),
    ]).features[0]!;
    expect(se.properties?.rotate).toBeCloseTo(45, 1);
  });

  it('names the airway once per run of legs on it, on the longest leg, and never for directs', () => {
    const waypoints = [
      wp({ id: 'A', via: 'DRCT', latitude: 40, longitude: -80 }),
      wp({ id: 'B', via: 'UL620', latitude: 40, longitude: -79 }),
      wp({ id: 'C', via: 'UL620', latitude: 40, longitude: -77 }),
      wp({ id: 'D', via: 'UL620', latitude: 40, longitude: -76.5 }),
      wp({ id: 'E', via: 'M150', latitude: 40, longitude: -76 }),
      wp({ id: 'F', via: 'DRCT', latitude: 40, longitude: -75 }),
    ];
    const { features } = createLegLabelGeoJSON(waypoints);
    expect(features.map((f) => [f.properties?.airway, f.properties?.showAirway])).toEqual([
      ['UL620', false],
      ['UL620', true],
      ['UL620', false],
      ['M150', true],
      ['', false],
    ]);
    for (const f of features) expect(f.properties?.chip).toBe('route-chip-enroute');
  });

  it('puts the track designator in the track chip on legs flown on a NAT track', () => {
    const waypoints = [
      wp({ id: 'A', via: 'DRCT', latitude: 54, longitude: -15 }),
      wp({ id: '5420N', via: 'NATA', latitude: 54, longitude: -20 }),
      wp({ id: '5530N', via: 'NATA', latitude: 55, longitude: -30 }),
      wp({ id: 'B', via: 'DRCT', latitude: 50, longitude: -60 }),
    ];
    const { features } = createLegLabelGeoJSON(waypoints);
    expect(features.map((f) => [f.properties?.airway, f.properties?.chip])).toEqual([
      ['NATA', 'route-chip-track'],
      ['NATA', 'route-chip-track'],
      ['', 'route-chip-enroute'],
    ]);
  });

  it('skips zero-length legs', () => {
    const waypoints = [
      wp({ id: 'A', latitude: 40, longitude: -80 }),
      wp({ id: 'A2', latitude: 40, longitude: -80 }),
    ];
    expect(createLegLabelGeoJSON(waypoints).features).toHaveLength(0);
  });
});

describe('legLabelPlacement across the antimeridian', () => {
  it('puts the label on the leg, not on the far side of the globe', () => {
    const placed = legLabelPlacement(
      { latitude: 57, longitude: 170 },
      { latitude: 57, longitude: -170 }
    );
    expect(Math.abs(placed.lon)).toBeCloseTo(180, 6);
    // Eastbound: text reads along the leg, not flipped.
    expect(Math.abs(placed.rotate)).toBeLessThan(1);
  });
});

describe('flightPlanBounds', () => {
  const plan = (points: [number, number][]) =>
    ({
      waypoints: points.map(([latitude, longitude], i) => ({
        id: `P${i}`,
        latitude,
        longitude,
        found: true,
      })),
    }) as unknown as EnrichedFlightPlan;

  it('frames a Pacific crossing over the Pacific, with longitudes unwrapped past 180', () => {
    // San Francisco to Hong Kong by way of Alaska and Japan.
    const bounds = flightPlanBounds(
      plan([
        [37.6, -122.4],
        [57, -170],
        [45, 150],
        [22.3, 113.9],
      ])
    );
    expect(bounds).toEqual([
      [-246.1, 22.3],
      [-122.4, 57],
    ]);
  });

  it('is a plain box for an ordinary plan and null for an empty one', () => {
    expect(
      flightPlanBounds(
        plan([
          [52, 4],
          [50, 8],
        ])
      )
    ).toEqual([
      [4, 50],
      [8, 52],
    ]);
    expect(flightPlanBounds(plan([]))).toBeNull();
  });
});

describe('waypointBadgeId', () => {
  const paths = [
    { via: 'MODM1J', kind: 'sid' as const },
    { via: 'MOLI2A', kind: 'star' as const },
    { via: 'I36C', kind: 'approach' as const },
  ];
  it('colours airports, procedure fixes and enroute fixes differently', () => {
    expect(waypointBadgeId('ADEP', paths)).toBe('route-badge-airport');
    expect(waypointBadgeId('ADES', paths)).toBe('route-badge-airport');
    expect(waypointBadgeId('MODM1J', paths)).toBe('route-badge-sid');
    expect(waypointBadgeId('MOLI2A', paths)).toBe('route-badge-star');
    expect(waypointBadgeId('I36C', paths)).toBe('route-badge-approach');
    expect(waypointBadgeId('UL620', paths)).toBe('route-badge-enroute');
    expect(waypointBadgeId('DRCT')).toBe('route-badge-enroute');
  });

  // KMVY VOR RWY 06: the route flies direct to WERID, the approach's first fix (GitHub #395).
  it('colours a procedure fix by its procedure when the leg into it is direct', () => {
    const werid = { latitude: 41.25, longitude: -70.85 };
    const approach = [
      {
        via: 'S06',
        kind: 'approach' as const,
        path: [werid, { latitude: 41.3, longitude: -70.7 }],
      },
    ];
    expect(waypointBadgeId('DRCT', approach, werid)).toBe('route-badge-approach');
    expect(waypointBadgeId('V16', approach, werid)).toBe('route-badge-approach');
    expect(waypointBadgeId('DRCT', approach, { latitude: 41.0, longitude: -71.2 })).toBe(
      'route-badge-enroute'
    );
  });
});

/** Just enough of a MapLibre map to see what the layer does to sources and layers. */
function fakeMap() {
  const sources = new Map<
    string,
    { setData: ReturnType<typeof vi.fn>; data?: GeoJSON.FeatureCollection }
  >();
  const layers = new Set<string>();
  const addLayer = vi.fn((spec: { id: string }) => layers.add(spec.id));
  const removeLayer = vi.fn((id: string) => layers.delete(id));
  return {
    sources,
    addLayer,
    removeLayer,
    map: {
      getStyle: () => ({}),
      getSource: (id: string) => sources.get(id),
      addSource: (id: string, spec?: { data?: GeoJSON.FeatureCollection }) =>
        sources.set(id, { setData: vi.fn(), data: spec?.data }),
      removeSource: (id: string) => sources.delete(id),
      getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
      addLayer,
      removeLayer,
      hasImage: () => true,
      addImage: vi.fn(),
    },
  };
}

const plan = (ids: string[]) =>
  ({
    version: 1100,
    departure: { icao: 'EGLL' },
    arrival: { icao: 'KJFK' },
    waypoints: ids.map((id, i) =>
      wp({ id, type: i === 0 || i === ids.length - 1 ? 1 : 11, latitude: 50, longitude: -i })
    ),
  }) as unknown as Parameters<typeof addFlightPlanLayer>[1];

describe('addFlightPlanLayer', () => {
  it('updates an existing plan in place instead of removing and re-adding the layers', () => {
    const { map, sources, addLayer, removeLayer } = fakeMap();
    addFlightPlanLayer(map as never, plan(['EGLL', 'A', 'KJFK']));
    const created = addLayer.mock.calls.length;
    expect(created).toBeGreaterThan(0);
    addFlightPlanLayer(map as never, plan(['EGLL', 'A', 'B', 'KJFK']));
    expect(addLayer).toHaveBeenCalledTimes(created);
    expect(removeLayer).not.toHaveBeenCalled();
    const route = sources.get('flightplan-route-source')!;
    expect(route.setData).toHaveBeenCalledTimes(1);
  });

  // Holds were never drawn on the plan map, only in the airport card preview (GitHub #394).
  it('draws the procedure holds, a missed-approach hold with the missed line', () => {
    const { map, sources } = fakeMap();
    const route = plan(['EGLL', 'A', 'KJFK']);
    const ring = [
      { latitude: 50, longitude: -1 },
      { latitude: 50.1, longitude: -1 },
      { latitude: 50, longitude: -1 },
    ];
    route.procedurePaths = [
      {
        via: 'S06',
        kind: 'approach',
        path: [
          { latitude: 50, longitude: -1 },
          { latitude: 50, longitude: -2 },
        ],
        overlays: [
          { fixId: 'IAF', kind: 'holding', points: ring },
          { fixId: 'CLAMY', kind: 'holding', points: ring, missed: true },
        ],
      },
    ];
    addFlightPlanLayer(map as never, route);

    const holds = sources
      .get('flightplan-route-source')!
      .data!.features.filter((f) => f.properties?.hold);
    expect(holds.map((f) => [f.properties?.kind, f.properties?.missed ?? false])).toEqual([
      ['approach', false],
      ['missed', true],
    ]);
  });

  // A right-click on a plan fix reads its position from these properties, not the tile geometry.
  it('carries each waypoint position as properties for exact snapping', () => {
    const { map, sources } = fakeMap();
    addFlightPlanLayer(map as never, plan(['EGLL', 'A', 'KJFK']));
    const fixes = sources.get('flightplan-waypoints-source')!.data!.features;
    expect(fixes.map((f) => [f.properties?.latitude, f.properties?.longitude])).toEqual([
      [50, -0],
      [50, -1],
      [50, -2],
    ]);
  });

  it('takes the plan off the map when it has fewer than two waypoints', () => {
    const { map, removeLayer } = fakeMap();
    addFlightPlanLayer(map as never, plan(['EGLL', 'A', 'KJFK']));
    addFlightPlanLayer(map as never, plan(['EGLL']));
    expect(removeLayer).toHaveBeenCalled();
    expect(map.getLayer('flightplan-route-line')).toBeUndefined();
  });

  // GitHub #455. HAROB is an RNAV waypoint in earth_fix.dat (type W), JARIT a named
  // intersection (R) and BOSOX both (C): only the first is drawn with the RNAV star.
  it('draws an RNAV-only waypoint with the RNAV symbol and the others with the triangle', () => {
    const { map, sources } = fakeMap();
    const route = plan(['KSEA', 'HAROB', 'JARIT', 'BOSOX', 'KBOS']);
    route.waypoints[1] = wp({
      id: 'HAROB',
      latitude: 47.243333,
      longitude: -123.040833,
      rnav: true,
    });
    route.waypoints[2] = wp({ id: 'JARIT', latitude: 40.714042, longitude: -74.389031 });
    route.waypoints[3] = wp({
      id: 'BOSOX',
      latitude: 42.201886,
      longitude: -71.627678,
      rnav: false,
    });
    addFlightPlanLayer(map as never, route);

    const symbols = Object.fromEntries(
      sources
        .get('flightplan-waypoints-source')!
        .data!.features.map((f) => [f.properties?.id, f.properties?.symbolType])
    );
    expect(symbols).toMatchObject({
      KSEA: 'fp-airport',
      HAROB: 'fp-rnav',
      JARIT: 'fp-fix',
      BOSOX: 'fp-fix',
    });
  });
});
