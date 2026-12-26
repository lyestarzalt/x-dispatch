import { describe, expect, it } from 'vitest';
import type { FlightSummary, TrackPointTuple } from '@/types/flightRecorder';
import {
  WORLD_BOUNDS,
  altitudeProfile,
  boundsOfLines,
  logbookBounds,
  logbookMapData,
  sampleEvenly,
  tickStep,
  trackLine,
  unwrappedLine,
} from './logbookGeo';

function flight(id: string, dep: string | null, arr: string | null, preview: [number, number][]) {
  return {
    id,
    departure: dep ? { icao: dep, name: dep } : null,
    arrival: arr ? { icao: arr, name: arr } : null,
    preview,
  } as FlightSummary;
}

const point = (lat: number, lon: number, alt = 0): TrackPointTuple => [
  0,
  lat,
  lon,
  alt,
  0,
  0,
  0,
  0,
];

describe('sampleEvenly', () => {
  it('keeps the first and the last', () => {
    const out = sampleEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 4);
    expect(out).toEqual([0, 3, 6, 9]);
  });
  it('returns a short list as it is', () => {
    expect(sampleEvenly([1, 2], 10)).toEqual([1, 2]);
  });
});

describe('unwrappedLine', () => {
  it('carries a Pacific crossing past 180 instead of circling the globe', () => {
    // PHNL towards RJTT.
    const line = unwrappedLine([
      [21.3, -157.9],
      [30, -175],
      [34, 170],
      [35.5, 139.8],
    ]);
    expect(line.map((p) => p[0])).toEqual([-157.9, -175, -190, -220.2]);
  });
});

describe('logbookMapData', () => {
  const flights = [
    flight('a', 'DAAG', 'LFML', [
      [36.69, 3.21],
      [43.44, 5.21],
    ]),
    flight('b', 'LFML', 'DAAG', [
      [43.44, 5.21],
      [36.69, 3.21],
    ]),
    flight('manual', 'DAAG', 'LEBL', []),
  ];

  it('draws a line per flight with a track and one place per airport', () => {
    const data = logbookMapData(flights, 'b', null);
    expect(data.tracks.features.map((f) => [f.properties.id, f.properties.selected])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(data.places.features.map((f) => f.properties.icao).sort()).toEqual(['DAAG', 'LFML']);
  });

  it('draws the selected flight from its full track', () => {
    const full = trackLine([point(36.69, 3.21), point(40, 4), point(43.44, 5.21)]);
    const data = logbookMapData(flights, 'a', full);
    expect(data.tracks.features[0]!.geometry.coordinates).toHaveLength(3);
    expect(data.tracks.features[1]!.geometry.coordinates).toHaveLength(2);
  });
});

describe('logbookBounds', () => {
  it('frames a regional logbook by its flights', () => {
    const data = logbookMapData(
      [
        flight('a', 'DAAG', 'LFML', [
          [36.69, 3.21],
          [43.44, 5.21],
        ]),
      ],
      null,
      null
    );
    expect(logbookBounds(data)).toEqual([
      [3.21, 36.69],
      [5.21, 43.44],
    ]);
  });

  it('shows the world for a logbook that spans it', () => {
    const data = logbookMapData(
      [
        flight('a', 'KLAX', 'LFPG', [
          [33.9, -118.4],
          [49, 2.5],
        ]),
        flight('b', 'LFPG', 'YSSY', [
          [49, 2.5],
          [-33.9, 151.2],
        ]),
      ],
      null,
      null
    );
    expect(logbookBounds(data)).toEqual(WORLD_BOUNDS);
  });

  it('has nothing to frame for an empty logbook', () => {
    expect(logbookBounds(logbookMapData([], null, null))).toBeNull();
    expect(boundsOfLines([])).toBeNull();
  });
});

describe('altitudeProfile', () => {
  it('adds up the distance flown', () => {
    // One degree of latitude is 60 NM.
    const profile = altitudeProfile([point(0, 0, 100), point(1, 0, 5000), point(2, 0, -20)]);
    expect(profile.map((p) => Math.round(p.distanceNm))).toEqual([0, 60, 120]);
    expect(profile.map((p) => p.altitudeFt)).toEqual([100, 5000, 0]);
  });
});

describe('tickStep', () => {
  it('picks round steps', () => {
    expect(tickStep(520)).toBe(100);
    expect(tickStep(39000, 2)).toBe(10000);
    expect(tickStep(12)).toBe(2);
    expect(tickStep(0)).toBe(1);
  });
});
