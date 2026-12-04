import { describe, expect, it } from 'vitest';
import fixture from '@/lib/simbrief/__fixtures__/ofp-v2.json';
import { slimOfp } from '@/lib/simbrief/ofp';
import type { FlightSummary, LandingReport } from '@/types/flightRecorder';
import { logbookEntry, simbriefBriefing } from './briefing';

describe('simbriefBriefing', () => {
  const briefing = simbriefBriefing(slimOfp(fixture));

  it('reads the flight, route and levels from a real OFP (QTR050 OTHH-KJFK)', () => {
    expect(briefing.flight).toBe('QTR050');
    expect(briefing.from.icao).toBe('OTHH');
    expect(briefing.to.icao).toBe('KJFK');
    expect(briefing.aircraft.icao).toBe('A35K');
    expect(briefing.route.startsWith('DCT PATOM L934 DAVUS')).toBe(true);
    expect(briefing.initial_altitude_ft).toBe(34000);
    expect(briefing.step_climbs.at(-1)).toEqual({ at: 'PELTU', altitude_ft: 38000 });
    expect(briefing.time_enroute_min).toBe(798);
  });

  it('names the unit of the fuel and weight figures', () => {
    expect(briefing.weight_unit).toBe('kg');
    expect(briefing.fuel.block).toBe(98305);
    expect(briefing.weights.takeoff).toBe(290665);
  });

  it('leaves out the navlog and the NOTAMs', () => {
    const size = JSON.stringify(briefing).length;
    expect(size).toBeLessThan(4000);
    expect(JSON.stringify(briefing)).not.toMatch(/navlog|notam/i);
  });
});

describe('logbookEntry', () => {
  const landing: LandingReport = {
    at: 0,
    lat: 51.47,
    lon: -0.45,
    headingDeg: 270,
    groundspeedKt: 131.6,
    touchdownRateFpm: -182.4,
    indicatedRateFpm: -190,
    peakG: 1.2345,
    pitchDeg: 4.26,
    rollDeg: -0.44,
    pitchRateDegSec: 0,
    flare: 'good' as LandingReport['flare'],
    noseRateDegSec: null,
    floatSec: 4.24,
    bounces: 0,
    bounceRatesFpm: [],
    rating: 'great',
    runway: {
      icao: 'EGLL',
      airportName: 'London Heathrow',
      runway: '27L',
      runwayLengthM: 3660,
      distancePastThresholdM: 412.6,
      centerlineOffsetM: -1.26,
    },
  };
  const flight: FlightSummary = {
    id: 'f1',
    startedAt: Date.UTC(2026, 10, 30, 9, 15),
    endedAt: null,
    status: 'complete',
    aircraft: { icao: 'B738', name: 'Boeing 737-800', livery: null },
    departure: { icao: 'EHAM', name: 'Amsterdam Schiphol' },
    arrival: { icao: 'EGLL', name: 'London Heathrow' },
    blockTimeSec: 4500,
    airTimeSec: 3000,
    distanceNm: 201.4,
    maxAltFt: 24012,
    maxGroundspeedKt: 421.7,
    fuelStartKg: 6000,
    fuelEndKg: 3550.4,
    landing,
    landingCount: 1,
    pointCount: 900,
    preview: [[52.3, 4.76]],
  };

  it('gives the list line with the last landing and no track', () => {
    const entry = logbookEntry(flight);
    expect(entry).toMatchObject({
      id: 'f1',
      started: '2026-11-30T09:15:00.000Z',
      from: 'EHAM',
      to: 'EGLL',
      block_time_min: 75,
      air_time_min: 50,
      distance_nm: 201,
      fuel_burned_kg: 2450,
      landing_count: 1,
    });
    expect('landing' in entry && entry.landing).toMatchObject({
      rating: 'great',
      touchdown_rate_fpm: -182,
      peak_g: 1.23,
      runway: { airport: 'EGLL', runway: '27L', distance_past_threshold_m: 413 },
    });
    expect(JSON.stringify(entry)).not.toMatch(/preview|track/);
  });

  it('lists every landing when the full flight is read', () => {
    const entry = logbookEntry(flight, [landing, landing]);
    expect('landings' in entry && entry.landings).toHaveLength(2);
    expect('landing' in entry).toBe(false);
  });
});
