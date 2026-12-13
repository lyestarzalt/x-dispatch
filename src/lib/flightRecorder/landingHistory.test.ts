import { describe, expect, it } from 'vitest';
import type { FlightSummary, LandingReport } from '@/types/flightRecorder';
import { landingHistory } from './landingHistory';

/** A logbook entry whose last landing was at `icao` with `rate` fpm, `at` ms. */
function flight(id: string, icao: string | null, rate: number, at: number): FlightSummary {
  const landing = {
    at,
    touchdownRateFpm: rate,
    runway: icao ? { icao, runway: '27L' } : null,
  } as LandingReport;
  return { id, landing } as FlightSummary;
}

describe('landingHistory', () => {
  const flights = [
    flight('a', 'EGLL', -310, 1),
    flight('b', 'EGLL', -142, 2),
    flight('c', 'EHAM', -90, 3),
    flight('d', null, -200, 4),
    { id: 'e', landing: null } as FlightSummary,
    flight('now', 'EGLL', -180, 5),
  ];

  it('gives the gentlest earlier touchdown at the same airport', () => {
    const h = landingHistory(flights, { flightId: 'now', icao: 'EGLL', touchdownRateFpm: -180 });
    expect(h.bestAtAirportFpm).toBe(-142);
    expect(h.isBestAtAirport).toBe(false);
  });

  it('says when this landing beats every earlier one there', () => {
    const h = landingHistory(flights, { flightId: 'now', icao: 'EGLL', touchdownRateFpm: -100 });
    expect(h.bestAtAirportFpm).toBe(-142);
    expect(h.isBestAtAirport).toBe(true);
  });

  it('leaves the flight on the card out, so it is not compared with itself', () => {
    const h = landingHistory(flights, { flightId: 'b', icao: 'EGLL', touchdownRateFpm: -142 });
    expect(h.bestAtAirportFpm).toBe(-180);
  });

  it('has no best where the pilot never landed before, or the runway is unknown', () => {
    expect(
      landingHistory(flights, { flightId: 'now', icao: 'KJFK', touchdownRateFpm: -100 })
        .bestAtAirportFpm
    ).toBeNull();
    expect(
      landingHistory(flights, { flightId: 'now', icao: null, touchdownRateFpm: -100 })
        .bestAtAirportFpm
    ).toBeNull();
  });

  it('averages the earlier flights, any airport', () => {
    const h = landingHistory(flights, { flightId: 'now', icao: 'EGLL', touchdownRateFpm: -180 });
    expect(h.recentCount).toBe(4);
    expect(h.recentAverageFpm).toBe(Math.round((-310 - 142 - 90 - 200) / 4));
  });

  it('averages only the ten most recent', () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      flight(`f${i}`, 'EGLL', i < 5 ? -900 : -100, i)
    );
    const h = landingHistory(many, { flightId: 'now', icao: 'EGLL', touchdownRateFpm: -180 });
    expect(h.recentCount).toBe(10);
    expect(h.recentAverageFpm).toBe(-100);
  });

  it('gives no average from a single earlier flight', () => {
    const h = landingHistory([flight('a', 'EGLL', -310, 1)], {
      flightId: 'now',
      icao: 'EGLL',
      touchdownRateFpm: -180,
    });
    expect(h.recentAverageFpm).toBeNull();
    expect(h.bestAtAirportFpm).toBe(-310);
  });
});
