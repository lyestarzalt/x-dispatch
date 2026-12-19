import { describe, expect, it } from 'vitest';
import { answerShape, parseFlightList, parseLayouts } from './flightList';

describe('parseFlightList', () => {
  it('reads flights written the way an OFP is, newest first', () => {
    const body = JSON.stringify({
      flightplans: [
        {
          params: { request_id: '111', time_generated: '1797660000' },
          origin: { icao_code: 'DAAE' },
          destination: { icao_code: 'LFPG' },
          aircraft: { icao_code: 'A333' },
          general: { icao_airline: 'DAH', flight_number: '1004' },
        },
        {
          params: { request_id: '222', time_generated: '1797670000' },
          origin: { icao_code: 'EHAM' },
          destination: { icao_code: 'EGLL' },
          aircraft: { icao_code: 'A320' },
          atc: { callsign: 'KLM1001' },
        },
      ],
    });
    expect(parseFlightList(body)).toEqual([
      {
        id: '222',
        origin: 'EHAM',
        destination: 'EGLL',
        aircraft: 'A320',
        flight: 'KLM1001',
        generatedMs: 1797670000000,
        pilotId: '',
      },
      {
        id: '111',
        origin: 'DAAE',
        destination: 'LFPG',
        aircraft: 'A333',
        flight: 'DAH1004',
        generatedMs: 1797660000000,
        pilotId: '',
      },
    ]);
  });

  it("reads SimBrief's own list: flat records named origin_icao, destination_icao, generated_time", () => {
    // Key names as GET /v2/flightplans answered on 2026-12-19; the values are made up.
    const body = JSON.stringify([
      {
        request_id: '170001',
        pilot_id: '123456',
        sequence_id: 'a1b2c3',
        static_id: '',
        generated_time: '1797660000',
        flight_number: '1004',
        origin_icao: 'DAAE',
        origin_runway: '08',
        destination_icao: 'LFPG',
        destination_runway: '27R',
        alternate_icao: ['LFPK'],
        aircraft_icao: 'A333',
        aircraft_name: 'A330-300',
        route: 'PECES N853 LUMAS',
        plan_initial_altitude: '40000',
      },
    ]);
    expect(parseFlightList(body)).toEqual([
      {
        id: '170001',
        origin: 'DAAE',
        destination: 'LFPG',
        aircraft: 'A333',
        flight: '1004',
        generatedMs: 1797660000000,
        pilotId: '123456',
      },
    ]);
  });

  it('reads a flat list and drops records without an ID or an airport', () => {
    const body = JSON.stringify([
      { request_id: '5', origin: 'kjfk', destination: 'egll', aircraft: 'b77w' },
      { request_id: '6', origin: 'KJFK' },
      { origin: 'KJFK', destination: 'EGLL' },
      { request_id: '5', origin: 'KJFK', destination: 'EGLL' },
    ]);
    expect(parseFlightList(body).map((f) => [f.id, f.origin, f.destination, f.aircraft])).toEqual([
      ['5', 'KJFK', 'EGLL', 'B77W'],
    ]);
  });

  it('gives nothing for an error body or no body', () => {
    expect(parseFlightList('{"error":"Unauthorized"}')).toEqual([]);
    expect(parseFlightList(null)).toEqual([]);
  });
});

describe('parseLayouts', () => {
  it('orders the layouts by use and drops malformed IDs', () => {
    const body = JSON.stringify({
      layouts: [
        { id: 'aal', name: 'AAL - American Airlines', popularity: 0.85 },
        { id: 'lido', name: 'LIDO - SimBrief Default', popularity: 86.9 },
        { id: 'bad id', name: 'x', popularity: 99 },
      ],
    });
    expect(parseLayouts(body)).toEqual([
      { id: 'lido', name: 'LIDO - SimBrief Default' },
      { id: 'aal', name: 'AAL - American Airlines' },
    ]);
    expect(parseLayouts('nope')).toEqual([]);
  });
});

describe('answerShape', () => {
  it('names keys and sizes and leaves every value out', () => {
    const shape = answerShape(
      JSON.stringify({ count: 2, flights: [{ id: 'SECRET', origin: { icao: 'EHAM' } }] })
    );
    expect(shape).toBe('{count: number, flights: [1 of {id, origin}]}');
    expect(shape).not.toContain('SECRET');
    expect(answerShape('<html>')).toBe('not JSON');
    expect(answerShape(null)).toBe('empty');
  });
});
