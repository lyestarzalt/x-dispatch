import { describe, expect, it } from 'vitest';
import type { Airport } from '@/lib/xplaneServices/dataService';
import type { NauticalMiles } from '@/types/units';
import { suggestAlternate } from './alternate';

const airport = (
  icao: string,
  lat: number,
  lon: number,
  extra: Partial<Airport> = {}
): Airport => ({
  icao,
  name: icao,
  lat,
  lon,
  type: 'land',
  isCustom: false,
  runwayCount: 2,
  surfaceType: 'paved',
  elevation: 0,
  hasProcedures: false,
  country: 'XX',
  ...extra,
});

const arrival = { icao: 'DEST', latitude: 50, longitude: 8 };

describe('suggestAlternate', () => {
  it('picks the nearest paved field outside the immediate vicinity', () => {
    const list = [
      airport('DEST', 50, 8),
      airport('TOOC', 50.1, 8), // 6 nm, too close
      airport('GOOD', 50.8, 8), // 48 nm
      airport('FARR', 52.5, 8), // 150 nm plus
      airport('GRAS', 50.5, 8, { surfaceType: 'unpaved' }),
    ];
    expect(suggestAlternate(list, arrival, 'ORIG', 'jet')?.icao).toBe('GOOD');
  });

  it('lets a piston use grass and never the departure', () => {
    const list = [airport('ORIG', 50.6, 8), airport('GRAS', 50.5, 8, { surfaceType: 'unpaved' })];
    expect(suggestAlternate(list, arrival, 'ORIG', 'prop')?.icao).toBe('GRAS');
    expect(suggestAlternate(list, arrival, 'ORIG', 'jet')).toBeNull();
  });

  it('searches no further than the range given, 150 NM by default', () => {
    const list = [
      airport('NEAR', 50.8, 8), // 48 nm
      airport('FAR1', 52, 8), // 120 nm
      airport('FAR2', 53, 8), // 180 nm
    ];
    expect(suggestAlternate(list.slice(1), arrival, null, 'jet')?.icao).toBe('FAR1');
    expect(suggestAlternate(list.slice(2), arrival, null, 'jet')).toBeNull();
    expect(suggestAlternate(list.slice(2), arrival, null, 'jet', 200 as NauticalMiles)?.icao).toBe(
      'FAR2'
    );
    expect(suggestAlternate(list, arrival, null, 'jet', 60 as NauticalMiles)?.icao).toBe('NEAR');
    expect(suggestAlternate(list.slice(1), arrival, null, 'jet', 60 as NauticalMiles)).toBeNull();
    // The range is inclusive at the edge: a field 60.04 NM out needs a 61 NM range.
    const edge = [airport('EDGE', 51, 8)];
    expect(suggestAlternate(edge, arrival, null, 'jet', 60 as NauticalMiles)).toBeNull();
    expect(suggestAlternate(edge, arrival, null, 'jet', 61 as NauticalMiles)?.icao).toBe('EDGE');
    // The closest fields stay out whatever the range: 20 NM is no diversion.
    expect(
      suggestAlternate([airport('TOOC', 50.1, 8)], arrival, null, 'jet', 60 as NauticalMiles)
    ).toBeNull();
  });

  it('prefers a second runway for jets when the distances are close', () => {
    const list = [
      airport('ONE', 50.6, 8, { runwayCount: 1 }), // 36 nm
      airport('TWO', 50.9, 8, { runwayCount: 2 }), // 54 nm
    ];
    expect(suggestAlternate(list, arrival, null, 'jet')?.icao).toBe('TWO');
    expect(suggestAlternate(list, arrival, null, 'turboprop')?.icao).toBe('ONE');
  });
});
