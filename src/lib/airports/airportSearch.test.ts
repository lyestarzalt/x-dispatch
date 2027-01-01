import { describe, expect, it } from 'vitest';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { buildAirportSearchIndex, searchAirports } from './airportSearch';

const airport = (icao: string, name: string) => ({ icao, name }) as Airport;

const index = buildAirportSearchIndex([
  airport('KLGA', 'La Guardia'),
  airport('XLGX', 'Somewhere'),
  airport('LGAV', 'Athens Eleftherios Venizelos'),
  airport('EGLL', 'London Heathrow'),
  airport('LGA', 'Short Code Field'),
  airport('KBOS', 'Boston Logan Lga Memorial'),
]);

const codes = (query: string, limit = 8) => searchAirports(index, query, limit).map((a) => a.icao);

describe('searchAirports', () => {
  it('finds nothing under two characters', () => {
    expect(codes('L')).toEqual([]);
    expect(codes('  ')).toEqual([]);
  });

  it('puts the exact code first, then codes starting with it, containing it, then names', () => {
    expect(codes('lga')).toEqual(['LGA', 'LGAV', 'KLGA', 'KBOS']);
  });

  it('finds an airport by its name in any case', () => {
    expect(codes('heathrow')).toEqual(['EGLL']);
  });

  it('honours the limit', () => {
    expect(codes('lg', 2)).toHaveLength(2);
  });

  it('puts a name that starts with the text before one that only contains it', () => {
    const names = buildAirportSearchIndex([
      airport('BIBL', 'Blonduos'),
      airport('EGLW', '[H] London Heliport'),
      airport('EGLC', 'London City'),
    ]);
    expect(searchAirports(names, 'lond', 8).map((a) => a.icao)).toEqual(['EGLC', 'EGLW', 'BIBL']);
  });

  it('puts the larger airport first among equal matches', () => {
    const names = buildAirportSearchIndex([
      { icao: 'EGAE', name: 'Londonderry Eglinton', runwayCount: 1, hasProcedures: false },
      { icao: 'EGLL', name: 'London Heathrow', runwayCount: 2, hasProcedures: true },
    ] as Airport[]);
    expect(searchAirports(names, 'lond', 8).map((a) => a.icao)).toEqual(['EGLL', 'EGAE']);
  });

  it('finds an airport by its IATA code', () => {
    const names = buildAirportSearchIndex([
      { icao: 'ELHR', name: 'Elsewhere' },
      { icao: 'EGLL', name: 'London Heathrow', iataCode: 'LHR' },
    ] as Airport[]);
    expect(searchAirports(names, 'lhr', 8).map((a) => a.icao)).toEqual(['EGLL', 'ELHR']);
  });
});

describe('searchAirports by the code X-Plane shows (GitHub #523)', () => {
  const portMcNeill = { icao: 'CAT5', aptId: 'AT5', name: 'Port McNeill' } as Airport;
  const shown = buildAirportSearchIndex([portMcNeill, airport('CAT4', 'Qualicum Beach')]);
  const found = (query: string) => searchAirports(shown, query, 8).map((a) => a.icao);

  it('finds Port McNeill as CAT5', () => {
    expect(found('cat5')).toEqual(['CAT5']);
  });

  it('still finds it by the header ID it had before', () => {
    expect(found('AT5')[0]).toBe('CAT5');
  });
});
