import { describe, expect, it } from 'vitest';
import type { ParsedAirport } from '@/types/apt';
import { selectedAirportNavLocation } from './useNavDataQuery';

const airport = (over: Partial<ParsedAirport>): ParsedAirport =>
  ({ metadata: {}, runways: [], waterRunways: [], ...over }) as unknown as ParsedAirport;

describe('selectedAirportNavLocation', () => {
  it('is the airport datum when apt.dat has one', () => {
    const a = airport({
      metadata: { datum_lat: '52.308055556', datum_lon: '4.764166667' },
      runways: [{ ends: [{ latitude: 1, longitude: 2 }] }] as never,
    });
    expect(selectedAirportNavLocation(a)).toEqual({
      latitude: 52.308055556,
      longitude: 4.764166667,
    });
  });

  it('falls back to the first runway end, then a water runway, then nothing', () => {
    expect(
      selectedAirportNavLocation(
        airport({ runways: [{ ends: [{ latitude: 1, longitude: 2 }] }] as never })
      )
    ).toEqual({ latitude: 1, longitude: 2 });
    expect(
      selectedAirportNavLocation(
        airport({ waterRunways: [{ ends: [{ latitude: 3, longitude: 4 }] }] as never })
      )
    ).toEqual({ latitude: 3, longitude: 4 });
    expect(selectedAirportNavLocation(airport({ metadata: { datum_lat: 'x' } }))).toBeNull();
    expect(selectedAirportNavLocation(null)).toBeNull();
  });
});
