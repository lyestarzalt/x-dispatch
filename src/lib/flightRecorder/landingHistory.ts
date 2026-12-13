import type { FlightSummary } from '@/types/flightRecorder';
import type { FeetPerMinute } from '@/types/units';

/** Flights the average looks back over. */
const RECENT_FLIGHTS = 10;
/** An average of one flight is that flight, so it starts at two. */
const MIN_FLIGHTS_FOR_AVERAGE = 2;

export interface LandingHistory {
  /** Gentlest earlier touchdown at the same airport; null when there is none. */
  bestAtAirportFpm: FeetPerMinute | null;
  /** This landing is gentler than every earlier one at the airport. */
  isBestAtAirport: boolean;
  /** Mean touchdown rate of the most recent earlier flights; null below two. */
  recentAverageFpm: FeetPerMinute | null;
  /** How many flights the average covers. */
  recentCount: number;
}

/**
 * Where a landing stands against the pilot's own logbook. Each flight counts by
 * its last landing, the one the logbook keeps in the list; the flight on the card
 * is left out. Touchdown rates are negative, so the gentlest is the highest.
 */
export function landingHistory(
  flights: FlightSummary[],
  current: { flightId: string; icao: string | null; touchdownRateFpm: FeetPerMinute }
): LandingHistory {
  const earlier = flights
    .filter((f) => f.id !== current.flightId && f.landing !== null)
    .map((f) => f.landing!)
    .sort((a, b) => b.at - a.at);

  const here = current.icao
    ? earlier.filter((l) => l.runway?.icao === current.icao).map((l) => l.touchdownRateFpm)
    : [];
  const bestAtAirportFpm = here.length > 0 ? Math.max(...here) : null;

  const recent = earlier.slice(0, RECENT_FLIGHTS).map((l) => l.touchdownRateFpm);
  const recentAverageFpm =
    recent.length >= MIN_FLIGHTS_FOR_AVERAGE
      ? Math.round(recent.reduce((sum, rate) => sum + rate, 0) / recent.length)
      : null;

  return {
    bestAtAirportFpm,
    isBestAtAirport: bestAtAirportFpm !== null && current.touchdownRateFpm > bestAtAirportFpm,
    recentAverageFpm,
    recentCount: recent.length,
  };
}
