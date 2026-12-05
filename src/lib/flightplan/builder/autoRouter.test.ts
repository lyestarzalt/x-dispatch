import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirwaySegment } from '@/types/navigation';
import { autoRoute } from './autoRouteInProcess';
import {
  NearestK,
  bandAllows,
  compressPath,
  crossTrackNm,
  legCrossesArea,
  limitToFeet,
  longitudeRanges,
  nearestWithinNm,
  nodesWithinNm,
  resetAutoRouterCacheForTests,
} from './autoRouter';
import { greatCircleNm } from './geometry';
import {
  type NatMessage,
  parseNatMessage,
  resetOceanicTracksForTests,
  setNatMessages,
  setOceanicTracks,
} from './oceanicTracks';

interface MockFix {
  id: string;
  areaCode: string;
  latitude: number;
  longitude: number;
}
// Settable per test; one fix far from every test route keeps the graph from being empty.
const navdata = vi.hoisted(() => ({
  airways: [] as unknown[],
  airspaces: [] as unknown[],
  waypoints: [{ id: 'ZZZZZ', areaCode: 'EG', latitude: 60, longitude: -5 }] as unknown[],
  waypointQueries: 0,
  /** The boxes asked for, as [minLat, maxLat, minLon, maxLon]. */
  boxes: [] as number[][],
}));
vi.mock('@/lib/xplaneServices/dataService/navdata/navCache', () => ({
  getAllAirwaysFromDb: () => navdata.airways,
  getNavaidsInBounds: () => [],
  getWaypointPositionsInBounds: (
    minLat: number,
    maxLat: number,
    minLon: number,
    maxLon: number
  ) => {
    navdata.waypointQueries++;
    navdata.boxes.push([minLat, maxLat, minLon, maxLon]);
    return navdata.waypoints;
  },
  getAirspacesInBounds: () => navdata.airspaces,
}));
vi.mock('@/lib/utils/logger', () => {
  const noop = new Proxy({}, { get: () => () => {} });
  return { default: new Proxy({}, { get: () => noop }) };
});

const BASE_FIXES: MockFix[] = [{ id: 'ZZZZZ', areaCode: 'EG', latitude: 60, longitude: -5 }];

function segment(name: string, from: MockFix, to: MockFix): AirwaySegment {
  return {
    name,
    fromFix: from.id,
    fromRegion: from.areaCode,
    fromNavaidType: 11,
    toFix: to.id,
    toRegion: to.areaCode,
    toNavaidType: 11,
    isHigh: true,
    direction: 0,
    baseFl: 0,
    topFl: 0,
  } as AirwaySegment;
}

beforeEach(() => {
  navdata.airways = [];
  navdata.waypoints = [...BASE_FIXES];
  navdata.waypointQueries = 0;
  navdata.boxes = [];
  resetAutoRouterCacheForTests();
  resetOceanicTracksForTests();
});

// The oceanic pass looked at every fix for each fix with few neighbours: about 11 s of the
// 13 s OTHH to KMIA took with a NAT track chosen. The grid must find exactly the same fixes.
describe('nodesWithinNm', () => {
  const seeded = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const r = seeded(20261124);
  const positions = new Map<string, { latitude: number; longitude: number }>();
  for (let i = 0; i < 4000; i++) {
    positions.set(`F${i}`, { latitude: r() * 178 - 89, longitude: r() * 360 - 180 });
  }
  // Crowd the hard places: near both poles and on both sides of the antimeridian.
  for (let i = 0; i < 600; i++) {
    positions.set(`P${i}`, { latitude: 80 + r() * 9.9, longitude: r() * 360 - 180 });
    positions.set(`S${i}`, { latitude: -80 - r() * 9.9, longitude: r() * 360 - 180 });
    positions.set(`A${i}`, {
      latitude: r() * 120 - 60,
      longitude: (r() < 0.5 ? 175 : -180) + r() * 5,
    });
  }
  const keys = [...positions.keys()];
  const scan = (from: string, minNm: number, maxNm: number) =>
    keys.filter((k) => {
      if (k === from) return false;
      const nm = greatCircleNm(positions.get(from)!, positions.get(k)!);
      return nm > minNm && nm <= maxNm;
    });

  it('finds the same fixes, in the same order, as looking at every fix', () => {
    const grid = nodesWithinNm(keys, positions);
    for (const from of keys.filter((_, i) => i % 7 === 0)) {
      expect(grid(from, 100, 700)).toEqual(scan(from, 100, 700));
    }
  });

  it('keeps the same nearest fixes as sorting the whole result by distance', () => {
    const grid = nodesWithinNm(keys, positions);
    const nearest = nearestWithinNm(keys, positions, 8);
    for (const from of keys.filter((_, i) => i % 7 === 0)) {
      const p = positions.get(from)!;
      const sorted = grid(from, 100, 700)
        .map((key) => ({ key, nm: greatCircleNm(p, positions.get(key)!) }))
        .sort((x, y) => x.nm - y.nm)
        .slice(0, 8);
      expect(nearest(from, 100, 700)).toEqual(sorted);
    }
  });
});

describe('NearestK', () => {
  it('keeps what a stable sort by distance keeps, ties in arrival order', () => {
    let seed = 7;
    const r = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let run = 0; run < 300; run++) {
      // Few distinct distances, so ties are everywhere, including at the cut.
      const stream = Array.from({ length: Math.floor(r() * 40) }, (_, i) => ({
        key: `K${i}`,
        nm: Math.floor(r() * 6),
      }));
      const nearest = new NearestK(6);
      stream.forEach((c, i) => nearest.offer(c.key, c.nm, i));
      const sorted = [...stream].sort((x, y) => x.nm - y.nm).slice(0, 6);
      expect(nearest.keys).toEqual(sorted.map((c) => c.key));
      expect(nearest.nms).toEqual(sorted.map((c) => c.nm));
      expect(nearest.count).toBe(stream.length);
    }
  });
});

describe('longitudeRanges', () => {
  it('pads a span that stays on one side of the antimeridian', () => {
    expect(longitudeRanges([4.7, -73.8], 5)).toEqual([[-78.8, 9.7]]);
  });

  it('splits a Pacific crossing into two spans meeting at 180', () => {
    expect(longitudeRanges([139.8, -118.4], 5)).toEqual([
      [134.8, 180],
      [-180, -113.4],
    ]);
  });
});

describe('crossTrackNm', () => {
  const a = { latitude: 40, longitude: -20 };
  const b = { latitude: 60, longitude: -20 };
  it('is zero on the track and grows with the offset', () => {
    expect(crossTrackNm(a, b, { latitude: 50, longitude: -20 })).toBeLessThan(0.01);
    // One degree of longitude at 50N is about 38.6 nm.
    const off = crossTrackNm(a, b, { latitude: 50, longitude: -19 });
    expect(off).toBeGreaterThan(38);
    expect(off).toBeLessThan(39);
  });
});

describe('compressPath', () => {
  it('keeps entry and exit fixes of each airway and every direct fix', () => {
    const text = compressPath([
      { fixId: 'ARNEM', airway: 'UL620' },
      { fixId: 'RKN', airway: 'UL620' },
      { fixId: 'OSN', airway: 'T180' },
      { fixId: 'KEKIX', airway: null },
    ]);
    expect(text).toBe('ARNEM UL620 OSN T180 KEKIX');
  });

  it('writes direct legs with DCT', () => {
    expect(
      compressPath([
        { fixId: 'AAA', airway: null },
        { fixId: 'BBB', airway: null },
      ])
    ).toBe('AAA DCT BBB');
  });

  it('handles a single fix', () => {
    expect(compressPath([{ fixId: 'ONLY', airway: null }])).toBe('ONLY');
  });
});

describe('bandAllows', () => {
  const seg = (baseFl: number, topFl: number) =>
    ({ baseFl, topFl }) as unknown as import('@/types/navigation').AirwaySegment;

  it('accepts open bands and levels inside the band', () => {
    expect(bandAllows(seg(0, 0), 410)).toBe(true);
    expect(bandAllows(seg(245, 460), 410)).toBe(true);
    expect(bandAllows(seg(245, 0), 410)).toBe(true);
  });

  it('rejects levels below the base or above the top', () => {
    expect(bandAllows(seg(245, 460), 90)).toBe(false);
    expect(bandAllows(seg(85, 245), 410)).toBe(false);
  });
});

describe('limitToFeet', () => {
  it('reads flight levels, feet and the ground and unlimited markers', () => {
    expect(limitToFeet('FL195')).toBe(19500);
    expect(limitToFeet('5000ft')).toBe(5000);
    expect(limitToFeet('GND')).toBe(0);
    expect(limitToFeet('UNL')).toBe(Infinity);
    expect(limitToFeet('notes')).toBeNull();
  });
});

describe('legCrossesArea', () => {
  const square = {
    ring: [
      [10, 50],
      [11, 50],
      [11, 51],
      [10, 51],
    ] as [number, number][],
    minLat: 50,
    maxLat: 51,
    minLon: 10,
    maxLon: 11,
    penalty: 2,
  };

  it('detects a leg passing through and ignores one passing beside', () => {
    expect(
      legCrossesArea({ latitude: 50.5, longitude: 9 }, { latitude: 50.5, longitude: 12 }, square)
    ).toBe(true);
    expect(
      legCrossesArea({ latitude: 52, longitude: 9 }, { latitude: 52, longitude: 12 }, square)
    ).toBe(false);
    expect(
      legCrossesArea({ latitude: 50.5, longitude: 10.5 }, { latitude: 53, longitude: 12 }, square)
    ).toBe(true);
  });
});

describe('autoRoute and NAT tracks', () => {
  const past = new Date(Date.now() - 3_600_000).toISOString();
  const far = new Date(Date.now() + 3_600_000).toISOString();
  const message = [
    'A 54/15 54/20 54/30 54/40',
    'EAST LVLS NIL',
    'WEST LVLS 340 350 360',
    'B 50/15 50/20 50/30 50/40',
    'EAST LVLS NIL',
    'WEST LVLS 340 350 360',
  ].join('\n');
  const input = {
    departure: { latitude: 50, longitude: -14.5 },
    arrival: { latitude: 50, longitude: -41 },
    from: { latitude: 50, longitude: -14.5 },
    to: { latitude: 50, longitude: -41 },
    cruiseAltitudeFt: 35000,
  };

  it('takes the nearer track when none is chosen', () => {
    setOceanicTracks(parseNatMessage(message, past, far));
    expect(autoRoute(input)?.routeText).toContain('NATB');
  });

  it('routes through the chosen track even when another is shorter', () => {
    setOceanicTracks(parseNatMessage(message, past, far));
    const result = autoRoute({ ...input, track: 'NATA' });
    expect(result?.routeText).toContain('NATA');
    expect(result?.routeText).not.toContain('NATB');
  });

  it('flies a track whole: entry to exit, never joining or leaving at a mid point', () => {
    setOceanicTracks(parseNatMessage(message, past, far));
    // The destination sits beside the third point of track A.
    const near = {
      ...input,
      departure: { latitude: 54, longitude: -14.5 },
      from: { latitude: 54, longitude: -14.5 },
      arrival: { latitude: 54.2, longitude: -31 },
      to: { latitude: 54.2, longitude: -31 },
    };
    const auto = autoRoute(near)?.routeText ?? '';
    expect(auto).not.toMatch(/NATA 5430N/);
    const chosen = autoRoute({ ...near, track: 'NATA' })?.routeText ?? '';
    expect(chosen).toMatch(/5415N NATA 5440N/);
  });

  it('penalises a track whose published levels skip the cruise level', () => {
    const levels = [
      'A 50/15 50/20 50/30 50/40',
      'EAST LVLS NIL',
      'WEST LVLS 350 360 370 400',
      'B 5030/15 5030/20 5030/30 5030/40',
      'EAST LVLS NIL',
      'WEST LVLS 380',
    ].join('\n');
    setOceanicTracks(parseNatMessage(levels, past, far));
    // A is the direct line; only its level list leaves FL380 out.
    expect(autoRoute({ ...input, cruiseAltitudeFt: 38000 })?.routeText).toContain('NATB');
    expect(autoRoute({ ...input, cruiseAltitudeFt: 36000 })?.routeText).toContain('NATA');
  });

  it("prefers the chosen track's NARs after the exit over an equal plain airway", () => {
    const exit = { id: 'EXITA', areaCode: 'CY', latitude: 50, longitude: -40 };
    const up = { id: 'UPFIX', areaCode: 'CY', latitude: 50.5, longitude: -43 };
    const down = { id: 'DNFIX', areaCode: 'CY', latitude: 49.5, longitude: -43 };
    const dest = { id: 'DESTF', areaCode: 'CY', latitude: 50, longitude: -46 };
    navdata.waypoints = [...BASE_FIXES, exit, up, down, dest];
    navdata.airways = [
      segment('N944A', exit, up),
      segment('N944A', up, dest),
      segment('Q100', exit, down),
      segment('Q100', down, dest),
    ];
    const withNar = [
      'A 50/15 50/20 50/30 EXITA',
      'EAST LVLS NIL',
      'WEST LVLS 350',
      'EUR RTS WEST NIL',
      'NAR N944A-',
    ].join('\n');
    setOceanicTracks(parseNatMessage(withNar, past, far));
    const result = autoRoute({ ...input, arrival: dest, to: dest, track: 'NATA' });
    expect(result?.routeText).toMatch(/EXITA N944A DESTF/);
  });

  it('joins a westbound track from its European feeder fix', () => {
    const feeder = { id: 'FEED1', areaCode: 'EG', latitude: 47, longitude: -10 };
    navdata.waypoints = [...BASE_FIXES, feeder];
    const text = [
      'F 47/15 47/20 47/30 47/40',
      'EAST LVLS NIL',
      'WEST LVLS 350',
      'EUR RTS WEST FEED1',
      'NAR NIL-',
    ].join('\n');
    setOceanicTracks(parseNatMessage(text, past, far));
    const result = autoRoute({
      departure: { latitude: 47, longitude: -9 },
      from: { latitude: 47, longitude: -9 },
      arrival: { latitude: 47, longitude: -41 },
      to: { latitude: 47, longitude: -41 },
      cruiseAltitudeFt: 35000,
    });
    expect(result?.routeText).toMatch(/^FEED1 DCT 4715N NATF 4740N/);
  });

  it('routes on the upcoming set when the direction flown has no set valid yet', () => {
    const from = new Date(Date.now() + 3_600_000).toISOString();
    const to = new Date(Date.now() + 7_200_000).toISOString();
    const upcomingWest: NatMessage = {
      origin: 'EGGX',
      eastbound: false,
      tmi: 1,
      validFrom: from,
      validTo: to,
      status: 'upcoming',
      remarks: '',
      tracks: parseNatMessage('A 50/15 50/20 50/30 50/40\nEAST LVLS NIL\nWEST LVLS 350', from, to),
    };
    // The eastbound set is the one valid now; it is no use westbound.
    const currentEast: NatMessage = {
      origin: 'CZQX',
      eastbound: true,
      tmi: 1,
      validFrom: past,
      validTo: far,
      status: 'current',
      remarks: '',
      tracks: parseNatMessage('Z 50/40 50/30 50/20 50/15\nEAST LVLS 350\nWEST LVLS NIL', past, far),
    };
    setNatMessages([currentEast, upcomingWest]);
    expect(autoRoute(input)?.routeText).toContain('NATA');
  });

  it('leaves the upcoming set alone while a set for that direction is valid, unless chosen', () => {
    const from = new Date(Date.now() + 3_600_000).toISOString();
    const to = new Date(Date.now() + 7_200_000).toISOString();
    const currentWest: NatMessage = {
      origin: 'EGGX',
      eastbound: false,
      tmi: 1,
      validFrom: past,
      validTo: far,
      status: 'current',
      remarks: '',
      tracks: parseNatMessage('B 50/15 50/20 50/30 50/40\nEAST LVLS NIL\nWEST LVLS 350', past, far),
    };
    const upcomingWest: NatMessage = {
      ...currentWest,
      validFrom: from,
      validTo: to,
      status: 'upcoming',
      tracks: parseNatMessage(
        'A 5030/15 5030/20 5030/30 5030/40\nEAST LVLS NIL\nWEST LVLS 350',
        from,
        to
      ),
    };
    setNatMessages([currentWest, upcomingWest]);
    expect(autoRoute(input)?.routeText).toContain('NATB');
    expect(autoRoute({ ...input, track: 'NATA' })?.routeText).toContain('NATA');
  });
});

describe('autoRoute and airway level bands', () => {
  const a = { id: 'AAAAA', areaCode: 'EG', latitude: 50, longitude: -10 };
  // Far enough north that the detour is well over 1.6 times the straight line.
  const m = { id: 'MMMMM', areaCode: 'EG', latitude: 70, longitude: -30 };
  const c = { id: 'CCCCC', areaCode: 'EG', latitude: 50, longitude: -50 };
  const input = {
    departure: { latitude: 50, longitude: -9 },
    from: { latitude: 50, longitude: -9 },
    arrival: { latitude: 50, longitude: -51 },
    to: { latitude: 50, longitude: -51 },
  };
  beforeEach(() => {
    navdata.waypoints = [...BASE_FIXES, a, m, c];
    navdata.airways = [
      // The straight line, but only published up to FL250.
      { ...segment('L10', a, c), isHigh: false, baseFl: 50, topFl: 250 },
      // The detour, published for the upper levels.
      { ...segment('UL28', a, m), baseFl: 245, topFl: 460 },
      { ...segment('UL28', m, c), baseFl: 245, topFl: 460 },
    ];
  });

  it('never flies an airway outside its published levels, even when it is the shortcut', () => {
    const high = autoRoute({ ...input, cruiseAltitudeFt: 36000 })?.routeText ?? '';
    expect(high).toContain('UL28');
    expect(high).not.toContain('L10');
    const low = autoRoute({ ...input, cruiseAltitudeFt: 20000 })?.routeText ?? '';
    expect(low).toContain('L10');
    expect(low).not.toContain('UL28');
  });

  it('goes direct rather than take an airway the cruise level is not allowed on', () => {
    navdata.airways = [{ ...segment('L10', a, c), isHigh: false, baseFl: 50, topFl: 250 }];
    const result = autoRoute({ ...input, cruiseAltitudeFt: 36000 });
    expect(result?.routeText ?? '').not.toContain('L10');
  });
});

describe('autoRoute direct legs in free route airspace', () => {
  it('flies direct between en-route fixes whose airways are closed at the cruise level', () => {
    // A chain of low-airway fixes 100 nm apart; the only upper segment is far away, so at
    // FL360 the airway graph is empty here and the route must be built from direct legs.
    const a = { id: 'AAAAA', areaCode: 'LF', latitude: 49, longitude: 2 };
    const b = { id: 'BBBBB', areaCode: 'LF', latitude: 47.5, longitude: 3 };
    const c = { id: 'CCCCC', areaCode: 'LF', latitude: 46, longitude: 4 };
    const d = { id: 'DDDDD', areaCode: 'LF', latitude: 44.5, longitude: 5 };
    const e = { id: 'EEEEE', areaCode: 'LF', latitude: 52, longitude: 10 };
    const f = { id: 'FFFFF', areaCode: 'LF', latitude: 52.5, longitude: 11 };
    navdata.waypoints = [...BASE_FIXES, a, b, c, d, e, f];
    navdata.airways = [
      { ...segment('R10', a, b), isHigh: false, baseFl: 50, topFl: 195 },
      { ...segment('R10', b, c), isHigh: false, baseFl: 50, topFl: 195 },
      { ...segment('R10', c, d), isHigh: false, baseFl: 50, topFl: 195 },
      { ...segment('UN1', e, f), baseFl: 245, topFl: 660 },
    ];
    const result = autoRoute({
      departure: { latitude: 49.1, longitude: 1.9 },
      from: { latitude: 49.1, longitude: 1.9 },
      arrival: { latitude: 44.4, longitude: 5.1 },
      to: { latitude: 44.4, longitude: 5.1 },
      cruiseAltitudeFt: 36000,
    });
    expect(result).not.toBeNull();
    expect(result!.routeText).not.toContain('R10');
    expect(result!.routeText).toMatch(/^AAAAA DCT/);
    expect(result!.routeText).toMatch(/DDDDD$/);
  });
});

describe('autoRoute search box', () => {
  it('follows the great circle poleward, so a New York to Hong Kong leg sees the Arctic', () => {
    const kjfk = { latitude: 40.6, longitude: -73.8 };
    const vhhh = { latitude: 22.3, longitude: 113.9 };
    autoRoute({ departure: kjfk, from: kjfk, arrival: vhhh, to: vhhh, cruiseAltitudeFt: 38000 });
    const maxLat = Math.max(...navdata.boxes.map((b) => b[1]!));
    // The great circle tops out near 75N; the box reaches well past both airports' latitudes.
    expect(maxLat).toBeGreaterThan(74);
    // Being that far north it covers every longitude, so Alaska and Siberia are both in.
    expect(navdata.boxes.some((b) => b[2]! <= -179 && b[3]! >= 179)).toBe(true);
  });

  it('keeps a mid-latitude box to the leg, padded, across the antimeridian', () => {
    const panc = { latitude: 61.2, longitude: -150 };
    const rjaa = { latitude: 35.8, longitude: 140.4 };
    autoRoute({ departure: panc, from: panc, arrival: rjaa, to: rjaa, cruiseAltitudeFt: 38000 });
    expect(navdata.boxes.length).toBeGreaterThanOrEqual(2);
    const covers = (lon: number) => navdata.boxes.some((b) => b[2]! <= lon && lon <= b[3]!);
    expect(covers(-170)).toBe(true);
    expect(covers(170)).toBe(true);
    // Nothing near Greenwich.
    expect(covers(0)).toBe(false);
  });
});

describe('autoRoute graph reuse', () => {
  it('reads the database once per call even when every pass runs', () => {
    // No airways and no tracks: the airways pass, the direct pass and the oceanic pass all
    // run and none finds a route, so the query count is the cost of the passes alone.
    const result = autoRoute({
      departure: { latitude: 50, longitude: -14.5 },
      arrival: { latitude: 50, longitude: -41 },
      from: { latitude: 50, longitude: -14.5 },
      to: { latitude: 50, longitude: -41 },
      cruiseAltitudeFt: 35000,
    });
    expect(result).toBeNull();
    expect(navdata.waypointQueries).toBe(1);
  });
});

describe('autoRoute and the airway preference', () => {
  const a = { id: 'AAAAA', areaCode: 'EG', latitude: 50, longitude: -10 };
  // A small detour: the high airway is about 8% longer than the low one.
  const m = { id: 'MMMMM', areaCode: 'EG', latitude: 53, longitude: -30 };
  const c = { id: 'CCCCC', areaCode: 'EG', latitude: 50, longitude: -50 };
  const input = {
    departure: { latitude: 50, longitude: -9 },
    from: { latitude: 50, longitude: -9 },
    arrival: { latitude: 50, longitude: -51 },
    to: { latitude: 50, longitude: -51 },
    cruiseAltitudeFt: 30000,
  };
  beforeEach(() => {
    navdata.waypoints = [...BASE_FIXES, a, m, c];
    navdata.airways = [
      { ...segment('L10', a, c), isHigh: false, baseFl: 50, topFl: 460 },
      { ...segment('UL28', a, m), baseFl: 50, topFl: 460 },
      { ...segment('UL28', m, c), baseFl: 50, topFl: 460 },
    ];
  });

  it('follows the cruise level by default: a high cruise takes the upper airway', () => {
    expect(autoRoute(input)?.routeText).toContain('UL28');
  });

  it('takes the low airway when the pilot prefers low airways, and the high one when asked', () => {
    expect(autoRoute({ ...input, airways: 'low' })?.routeText).toContain('L10');
    expect(autoRoute({ ...input, airways: 'high', cruiseAltitudeFt: 10000 })?.routeText).toContain(
      'UL28'
    );
  });
});

describe('autoRoute without direct legs', () => {
  // A to C is 77 NM; the only airway goes round by M, 164 NM, so the relaxed pass cuts across.
  const a = { id: 'AAAAA', areaCode: 'EG', latitude: 50, longitude: -10 };
  const m = { id: 'MMMMM', areaCode: 'EG', latitude: 51.2, longitude: -11 };
  const c = { id: 'CCCCC', areaCode: 'EG', latitude: 50, longitude: -12 };
  const input = {
    departure: { latitude: 50, longitude: -9.9 },
    from: { latitude: 50, longitude: -9.9 },
    arrival: { latitude: 50, longitude: -12.2 },
    to: { latitude: 50, longitude: -12.2 },
    cruiseAltitudeFt: 30000,
  };
  beforeEach(() => {
    navdata.waypoints = [...BASE_FIXES, a, m, c];
    // Only a long way round on airways; the direct pass would cut the corner from A to C.
    navdata.airways = [
      { ...segment('UL28', a, m), baseFl: 50, topFl: 460 },
      { ...segment('UL28', m, c), baseFl: 50, topFl: 460 },
    ];
  });

  it('keeps the long airway route when direct legs are off', () => {
    const shortcut = autoRoute(input);
    const airwaysOnly = autoRoute({ ...input, directLegs: false });
    expect(shortcut?.routeText).toBe('AAAAA DCT CCCCC');
    expect(airwaysOnly?.routeText).toBe('AAAAA UL28 CCCCC');
    expect(airwaysOnly!.distanceNm).toBeGreaterThan(shortcut!.distanceNm);
  });
});

describe('autoRoute and restricted airspace', () => {
  // A to C is 77 NM on UL10; UL28 goes round by M in 105 NM. A box of airspace sits on the
  // direct airway only.
  const a = { id: 'AAAAA', areaCode: 'EG', latitude: 50, longitude: -10 };
  const m = { id: 'MMMMM', areaCode: 'EG', latitude: 50.6, longitude: -11 };
  const c = { id: 'CCCCC', areaCode: 'EG', latitude: 50, longitude: -12 };
  const input = {
    departure: { latitude: 50, longitude: -9.9 },
    from: { latitude: 50, longitude: -9.9 },
    arrival: { latitude: 50, longitude: -12.2 },
    to: { latitude: 50, longitude: -12.2 },
    cruiseAltitudeFt: 30000,
  };
  const box = (cls: 'P' | 'R', lowerLimit = 'GND', upperLimit = 'UNL') => ({
    class: cls,
    name: `${cls} box`,
    lowerLimit,
    upperLimit,
    coordinates: [
      [-11.3, 49.9],
      [-10.7, 49.9],
      [-10.7, 50.1],
      [-11.3, 50.1],
    ],
  });
  beforeEach(() => {
    navdata.waypoints = [...BASE_FIXES, a, m, c];
    navdata.airways = [
      { ...segment('UL10', a, c), baseFl: 50, topFl: 460 },
      { ...segment('UL28', a, m), baseFl: 50, topFl: 460 },
      { ...segment('UL28', m, c), baseFl: 50, topFl: 460 },
    ];
  });
  afterEach(() => {
    navdata.airspaces = [];
  });

  it('takes the direct airway when nothing is in the way, whatever the setting', () => {
    expect(autoRoute(input)?.routeText).toBe('AAAAA UL10 CCCCC');
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid' })?.routeText).toBe(
      'AAAAA UL10 CCCCC'
    );
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid' })?.distanceNm).toBe(
      autoRoute(input)?.distanceNm
    );
  });

  it('routes round on airways even where a direct leg would cut through the area', () => {
    // Round by M the airway route is 196 NM: long enough for the direct-leg pass to run.
    const far = { ...m, latitude: 51.5 };
    navdata.waypoints = [...BASE_FIXES, a, far, c];
    navdata.airways = [
      { ...segment('UL10', a, c), baseFl: 50, topFl: 460 },
      { ...segment('UL28', a, far), baseFl: 50, topFl: 460 },
      { ...segment('UL28', far, c), baseFl: 50, topFl: 460 },
    ];
    navdata.airspaces = [box('R')];
    // Crossing allowed: the airway through the area is the shortcut it always was.
    expect(autoRoute(input)?.routeText).toBe('AAAAA UL10 CCCCC');
    // Routing round: the direct leg is charged for the area like the airway through it.
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid' })?.routeText).toBe(
      'AAAAA UL28 CCCCC'
    );
  });

  it('crosses a restricted area on a published airway by default', () => {
    navdata.airspaces = [box('R')];
    expect(autoRoute(input)?.routeText).toBe('AAAAA UL10 CCCCC');
    expect(autoRoute({ ...input, restrictedAirspace: 'cross' })?.routeText).toBe(
      'AAAAA UL10 CCCCC'
    );
  });

  it('routes round a restricted area when the pilot asks to avoid them', () => {
    navdata.airspaces = [box('R')];
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid' })?.routeText).toBe(
      'AAAAA UL28 CCCCC'
    );
  });

  it('routes round a prohibited area whatever the setting', () => {
    navdata.airspaces = [box('P')];
    expect(autoRoute(input)?.routeText).toBe('AAAAA UL28 CCCCC');
    expect(autoRoute({ ...input, restrictedAirspace: 'cross' })?.routeText).toBe(
      'AAAAA UL28 CCCCC'
    );
  });

  it('ignores an area that does not reach the cruise level', () => {
    navdata.airspaces = [box('R', 'GND', 'FL100')];
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid' })?.routeText).toBe(
      'AAAAA UL10 CCCCC'
    );
  });

  it('still crosses when the way round is far too long', () => {
    // Round by a far M the airway route is 250 NM, more than the penalised 77 NM crossing.
    const far = { ...m, latitude: 52 };
    navdata.waypoints = [...BASE_FIXES, a, far, c];
    navdata.airways = [
      { ...segment('UL10', a, c), baseFl: 50, topFl: 460 },
      { ...segment('UL28', a, far), baseFl: 50, topFl: 460 },
      { ...segment('UL28', far, c), baseFl: 50, topFl: 460 },
    ];
    navdata.airspaces = [box('R')];
    // Airways only: the long way round would also trigger the direct-leg pass.
    expect(autoRoute({ ...input, restrictedAirspace: 'avoid', directLegs: false })?.routeText).toBe(
      'AAAAA UL10 CCCCC'
    );
  });
});
