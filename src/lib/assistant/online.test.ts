import { describe, expect, it } from 'vitest';
import type { Airport } from '@/lib/xplaneServices/dataService';
import type { NetworkPilot, NetworkStation } from '@/types/networkTraffic';
import { busiestStaffed, onlineAtAirport, searchPilots } from './online';

const station = (
  callsign: string,
  role: NetworkStation['role'],
  atis?: string
): NetworkStation => ({
  network: 'vatsim',
  callsign,
  name: 'Jane Controller',
  frequency: '118.700',
  role,
  atis: atis ? { code: 'K', lines: [atis, 'RUNWAY 27R'] } : null,
});
const pilot = (departure: string, arrival: string) =>
  ({ flightPlan: { departure, arrival } }) as NetworkPilot;

const STATIONS = [
  station('EGLL_TWR', 'TWR'),
  station('EGLL_ATIS', 'ATIS', 'HEATHROW INFORMATION K'),
  station('EHAM_GND', 'GND'),
  station('LON_CTR', 'CTR'),
];
const PILOTS = [pilot('EGLL', 'EHAM'), pilot('EHAM', 'EGLL'), pilot('LFPG', 'EGLL')];
const AIRPORTS: Airport[] = [];

describe('onlineAtAirport', () => {
  it('lists the positions at the airport with its traffic, and no controller names', () => {
    const answer = onlineAtAirport('EGLL', STATIONS, PILOTS, AIRPORTS);
    expect(answer.departures).toBe(1);
    expect(answer.arrivals).toBe(2);
    expect(answer.positions.map((p) => p.callsign).sort()).toEqual(['EGLL_ATIS', 'EGLL_TWR']);
    const atis = answer.positions.find((p) => p.position === 'ATIS');
    expect(atis).toMatchObject({ atis_letter: 'K', atis: 'HEATHROW INFORMATION K RUNWAY 27R' });
    expect(JSON.stringify(answer)).not.toContain('Jane');
  });

  it('answers with no positions for an airport nobody staffs', () => {
    expect(onlineAtAirport('LFPG', STATIONS, PILOTS, AIRPORTS)).toEqual({
      airport: 'LFPG',
      positions: [],
      departures: 1,
      arrivals: 0,
    });
  });
});

describe('busiestStaffed', () => {
  it('orders staffed airports by filed traffic and leaves out en-route centres', () => {
    expect(busiestStaffed(STATIONS, PILOTS, AIRPORTS, 15)).toEqual({
      staffed_airports: 2,
      airports: [
        { airport: 'EGLL', positions: ['TWR'], departures: 1, arrivals: 2 },
        { airport: 'EHAM', positions: ['GND'], departures: 1, arrivals: 1 },
      ],
    });
    expect(busiestStaffed(STATIONS, PILOTS, AIRPORTS, 1).airports).toHaveLength(1);
  });
});

describe('searchPilots', () => {
  const flight = (
    callsign: string,
    aircraft: string,
    departure: string,
    arrival: string,
    latitude: number,
    longitude: number,
    onGround = false
  ) =>
    ({
      network: 'vatsim',
      id: 1234567,
      callsign,
      name: 'John Pilot',
      latitude,
      longitude,
      altitudeFt: onGround ? 83 : 36000.4,
      groundspeedKts: onGround ? 0 : 452.6,
      headingDeg: 271.2,
      transponder: '2200',
      onGround,
      flightPlan: {
        flightRules: 'IFR',
        aircraft,
        departure,
        arrival,
        alternate: null,
        cruiseAltitudeFt: 36000,
        route: 'DCT',
      },
    }) as NetworkPilot;
  const FLIGHTS = [
    flight('BAW117', 'B772', 'EGLL', 'KJFK', 51.6, -3.2),
    flight('BAW432', 'A320', 'EGLL', 'EHAM', 51.47, -0.45, true),
    flight('KLM1004', 'B738', 'EGLL', 'EHAM', 51.9, 2.1),
    flight('DLH400', 'A359', 'EDDF', 'KJFK', 53.0, -20.0),
  ];
  const PLACES = [{ icao: 'EGLL', name: 'Heathrow', lat: 51.47, lon: -0.45 }] as Airport[];
  const callsigns = (filter: Parameters<typeof searchPilots>[2]) =>
    searchPilots(FLIGHTS, PLACES, filter).flights?.map((f) => f.callsign);

  it('finds an airline by the start of the callsign, a type, and a city pair', () => {
    expect(callsigns({ callsign: 'baw' })).toEqual(['BAW117', 'BAW432']);
    expect(callsigns({ aircraft: 'b738' })).toEqual(['KLM1004']);
    expect(callsigns({ from: 'EGLL', to: 'EHAM' })).toEqual(['BAW432', 'KLM1004']);
    expect(callsigns({ to: 'KJFK', on_ground: false })).toEqual(['BAW117', 'DLH400']);
  });

  it('lists the flights around an airport nearest first', () => {
    expect(callsigns({ near: 'EGLL', within_nm: 150 })).toEqual(['BAW432', 'KLM1004', 'BAW117']);
    expect(callsigns({ near: 'EGLL', within_nm: 150, on_ground: true })).toEqual(['BAW432']);
    expect(searchPilots(FLIGHTS, PLACES, { near: 'ZZZZ' }).error).toContain('ZZZZ');
  });

  it('gives position and speed rounded, and never a name or a network ID', () => {
    const answer = searchPilots(FLIGHTS, PLACES, { callsign: 'BAW117' });
    expect(answer).toMatchObject({ pilots_online: 4, matching: 1 });
    expect(answer.flights?.[0]).toMatchObject({
      aircraft: 'B772',
      from: 'EGLL',
      to: 'KJFK',
      altitude_ft: 36000,
      groundspeed_kts: 453,
      on_ground: false,
    });
    const text = JSON.stringify(answer);
    expect(text).not.toContain('John');
    expect(text).not.toContain('1234567');
  });
});
