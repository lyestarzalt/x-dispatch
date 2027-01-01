import { describe, expect, it } from 'vitest';
import {
  NO_AIRPORT_CODES,
  buildAirportCodes,
  findAirport,
  shownAirportIds,
  withHeaderAirportIds,
  withShownPlanAirports,
  xplaneCode,
} from './xplaneCode';

describe('xplaneCode', () => {
  it('takes the local code when there is no ICAO or FAA code (Port McNeill, AT5 / CAT5)', () => {
    expect(xplaneCode({ header: 'AT5', localCode: 'CAT5' })).toBe('CAT5');
  });

  it('prefers the ICAO code, then the FAA code, then the local code', () => {
    expect(xplaneCode({ header: 'X1', icaoCode: 'KAAA', faaCode: 'AAA', localCode: 'LOC1' })).toBe(
      'KAAA'
    );
    expect(xplaneCode({ header: 'X1', faaCode: 'AAA', localCode: 'LOC1' })).toBe('AAA');
  });

  it('keeps the header ID when the airport has no other code', () => {
    expect(xplaneCode({ header: 'eddm' })).toBe('EDDM');
    expect(xplaneCode({ header: 'EDDM', icaoCode: null, faaCode: '', localCode: '  ' })).toBe(
      'EDDM'
    );
  });

  it('passes over a code that cannot be an airport ID', () => {
    expect(xplaneCode({ header: 'X1', icaoCode: 'N/A', localCode: 'CAT5' })).toBe('CAT5');
    expect(xplaneCode({ header: 'X1', icaoCode: 'TOOLONGCODE' })).toBe('X1');
  });
});

describe('buildAirportCodes', () => {
  const codes = buildAirportCodes([
    { header: 'AT5', localCode: 'CAT5' },
    { header: 'AT4', localCode: 'CAT4' },
    { header: 'EDDM', icaoCode: 'EDDM' },
    // Two airports claim KDUP: neither can be found by it.
    { header: 'D1', icaoCode: 'KDUP' },
    { header: 'D2', faaCode: 'KDUP' },
    // XOLD's code is the header ID of another airport.
    { header: 'XOLD', icaoCode: 'KREAL' },
    { header: 'KREAL' },
  ]);

  it('shows X-Plane code for an airport and finds the airport by it', () => {
    expect(codes.shown('AT5')).toBe('CAT5');
    expect(codes.header('CAT5')).toBe('AT5');
    expect(codes.header('cat4')).toBe('AT4');
  });

  it('still finds an airport by its header ID', () => {
    expect(codes.header('AT5')).toBe('AT5');
    expect(codes.shown('EDDM')).toBe('EDDM');
  });

  it('leaves airports that share a code on their header IDs', () => {
    expect(codes.shown('D1')).toBe('D1');
    expect(codes.shown('D2')).toBe('D2');
    expect(codes.header('KDUP')).toBe('KDUP');
  });

  it('never gives an airport the header ID of another', () => {
    expect(codes.shown('XOLD')).toBe('XOLD');
    expect(codes.header('KREAL')).toBe('KREAL');
  });

  it('lists the code before the header ID for navigation data lookups', () => {
    expect(codes.forms('AT5')).toEqual(['CAT5', 'AT5']);
    expect(codes.forms('CAT5')).toEqual(['CAT5', 'AT5']);
    expect(codes.forms('EDDM')).toEqual(['EDDM']);
    expect(codes.forms('ZZZZ')).toEqual(['ZZZZ']);
  });

  it('keeps the header ID the navigation data files the airport under (PABP / 78K)', () => {
    const filed = new Set(['PABP', 'CAT5']);
    const known = buildAirportCodes(
      [
        { header: 'PABP', faaCode: '78K' },
        { header: 'AT5', localCode: 'CAT5' },
        { header: 'XEN001Z', icaoCode: 'ENHO' },
      ],
      (id) => filed.has(id)
    );
    expect(known.shown('PABP')).toBe('PABP');
    expect(known.header('78K')).toBe('78K');
    expect(known.shown('AT5')).toBe('CAT5');
    expect(known.shown('XEN001Z')).toBe('ENHO');
  });

  it('counts the airports shown under another code', () => {
    expect(codes.renamed).toBe(2);
  });

  it('maps every ID to itself when it knows no airport', () => {
    expect(NO_AIRPORT_CODES.shown('at5')).toBe('AT5');
    expect(NO_AIRPORT_CODES.header('cat5')).toBe('CAT5');
  });
});

describe('withHeaderAirportIds', () => {
  const codes = buildAirportCodes([{ header: 'AT5', localCode: 'CAT5' }]);

  it('starts a flight at the header ID, as launches always have', () => {
    const flight = { aircraft: { path: 'a.acf' }, ramp_start: { airport_id: 'CAT5', ramp: 'A1' } };
    expect(withHeaderAirportIds(flight, codes)).toEqual({
      aircraft: { path: 'a.acf' },
      ramp_start: { airport_id: 'AT5', ramp: 'A1' },
    });
    expect(flight.ramp_start.airport_id).toBe('CAT5');
  });

  it('does the same for a runway start and leaves other flights alone', () => {
    const runway = { runway_start: { airport_id: 'CAT5', runway: '11' } };
    expect(withHeaderAirportIds(runway, codes).runway_start.airport_id).toBe('AT5');
    const air = { lle_air_start: { latitude: 1, longitude: 2 }, ramp_start: undefined };
    expect(withHeaderAirportIds(air, codes)).toEqual(air);
  });
});

describe('findAirport', () => {
  const airports = [
    { icao: 'CAT5', aptId: 'AT5', name: 'Port McNeill' },
    { icao: 'EDDM', name: 'Munich' },
    // An airport whose shown code is another's old header ID: the shown code wins.
    { icao: 'AT5X', aptId: 'EDDM', name: 'Elsewhere' },
  ];

  it('finds an airport by its shown code or by the header ID saved before', () => {
    expect(findAirport(airports, 'cat5')?.name).toBe('Port McNeill');
    expect(findAirport(airports, 'AT5')?.name).toBe('Port McNeill');
    expect(findAirport(airports, 'EDDM')?.name).toBe('Munich');
  });

  it('finds nothing for an unknown or empty ID', () => {
    expect(findAirport(airports, 'ZZZZ')).toBeUndefined();
    expect(findAirport(airports, null)).toBeUndefined();
  });
});

describe('shownAirportIds', () => {
  const airports = [{ icao: 'CAT5', aptId: 'AT5' }, { icao: 'EDDM' }];

  it('moves a favourite saved under the header ID to the shown code', () => {
    expect(shownAirportIds(['EDDM', 'AT5'], airports)).toEqual(['EDDM', 'CAT5']);
  });

  it('does not list an airport twice', () => {
    expect(shownAirportIds(['CAT5', 'AT5'], airports)).toEqual(['CAT5']);
  });

  it('gives the same array back when nothing changes, and keeps unknown IDs', () => {
    const saved = ['EDDM', 'CAT5', 'GONE'];
    expect(shownAirportIds(saved, airports)).toBe(saved);
    expect(shownAirportIds(saved, [])).toBe(saved);
  });
});

describe('withShownPlanAirports', () => {
  const codes = buildAirportCodes([{ header: 'AT5', localCode: 'CAT5' }, { header: 'CYZT' }]);

  it('puts a plan saved under the header ID on the code X-Plane accepts', () => {
    const draft = {
      departure: { icao: 'AT5', latitude: 50.57, longitude: -127.02 },
      arrival: { icao: 'CYZT', latitude: 50.68, longitude: -127.36 },
      alternate: null,
      routeText: '',
    };
    const shown = withShownPlanAirports(draft, codes);
    expect(shown.departure).toEqual({ icao: 'CAT5', latitude: 50.57, longitude: -127.02 });
    expect(shown.arrival).toBe(draft.arrival);
    expect(shown.alternate).toBeNull();
  });

  it('leaves an airport the app does not know as typed', () => {
    const draft = { departure: { icao: 'ZZZZ' }, arrival: null };
    expect(withShownPlanAirports(draft, codes).departure).toBe(draft.departure);
  });
});
