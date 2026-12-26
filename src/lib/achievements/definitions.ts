import { sunPosition } from '@/lib/map/solar/solarPosition';
import type { AchievementGroup, AchievementId, AchievementMeasure } from '@/types/achievements';
import type { FlightSummary } from '@/types/flightRecorder';
import type { Feet } from '@/types/units';

export interface AirportFacts {
  elevationFt: Feet | null;
  country: string | null;
}

export interface AchievementContext {
  /** Elevation and country of an airport, null when the airport is not in the database. */
  airport: (icao: string) => AirportFacts | null;
}

/** Fed the counted flights oldest first; returns the achievement's value after each one. */
export type AchievementTracker = (flight: FlightSummary) => number;

export interface AchievementDefinition {
  id: AchievementId;
  group: AchievementGroup;
  measure: AchievementMeasure;
  /** Thresholds in the measure's unit, lowest first. */
  levels: readonly number[];
  hidden?: true;
  track: (context: AchievementContext) => AchievementTracker;
}

const HOUR_S = 3600;
const DAY_MS = 86_400_000;

/** Airports an airline sends only specially trained captains to. */
export const CAPTAINS_ONLY_AIRPORTS: readonly string[] = [
  'VNLK',
  'LOWI',
  'TNCM',
  'LFLJ',
  'VQPR',
  'LPMA',
  'TNCS',
  'LXGB',
];

/** The sun this far under the horizon ends civil twilight. */
const NIGHT_SUN_ALTITUDE_DEG = -6;

/** A flight counts once it was recorded to the end and landed at least once. */
export function countsTowardsAchievements(flight: FlightSummary): boolean {
  return flight.status === 'complete' && (flight.landingCount >= 1 || flight.landing !== null);
}

function landedAtNight(flight: FlightSummary): boolean {
  const landing = flight.landing;
  if (!landing) return false;
  return sunPosition(landing.at, landing.lat, landing.lon).altitude < NIGHT_SUN_ALTITUDE_DEG;
}

/** Weeks since the epoch, Monday to Sunday in UTC. */
function weekIndex(epochMs: number): number {
  return Math.floor((epochMs / DAY_MS + 3) / 7);
}

function sum(of: (flight: FlightSummary) => number): () => AchievementTracker {
  return () => {
    let total = 0;
    return (flight) => (total += of(flight));
  };
}

function count(test: (flight: FlightSummary) => boolean): () => AchievementTracker {
  return sum((flight) => (test(flight) ? 1 : 0));
}

function highest(of: (flight: FlightSummary) => number): () => AchievementTracker {
  return () => {
    let best = 0;
    return (flight) => (best = Math.max(best, of(flight)));
  };
}

/** The longest unbroken run of flights passing the test. */
function longestRun(test: (flight: FlightSummary) => boolean): () => AchievementTracker {
  return () => {
    let run = 0;
    let best = 0;
    return (flight) => {
      run = test(flight) ? run + 1 : 0;
      return (best = Math.max(best, run));
    };
  };
}

function distinct(of: (flight: FlightSummary) => string | null | undefined) {
  return (): AchievementTracker => {
    const seen = new Set<string>();
    return (flight) => {
      const key = of(flight);
      if (key) seen.add(key);
      return seen.size;
    };
  };
}

const arrival = (flight: FlightSummary) => flight.arrival?.icao.toUpperCase() ?? null;

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    id: 'stripes',
    group: 'milestones',
    measure: 'airTime',
    levels: [10 * HOUR_S, 100 * HOUR_S, 1000 * HOUR_S],
    track: sum((f) => f.airTimeSec),
  },
  {
    id: 'clearedToLand',
    group: 'milestones',
    measure: 'count',
    levels: [25, 250, 2500],
    track: sum((f) => Math.max(1, f.landingCount)),
  },
  {
    id: 'greatCircle',
    group: 'milestones',
    measure: 'distance',
    // The second level is once round the Earth.
    levels: [5000, 21_600, 100_000],
    track: sum((f) => f.distanceNm),
  },
  {
    id: 'stayCurrent',
    group: 'milestones',
    measure: 'count',
    levels: [4, 12, 52],
    track: () => {
      let last: number | null = null;
      let run = 0;
      let best = 0;
      return (flight) => {
        const week = weekIndex(flight.startedAt);
        if (last === null || week > last + 1) run = 1;
        else if (week === last + 1) run += 1;
        last = last === null ? week : Math.max(last, week);
        return (best = Math.max(best, run));
      };
    },
  },
  {
    id: 'greaser',
    group: 'skill',
    measure: 'count',
    levels: [1, 25, 100],
    track: count((f) => f.landing?.rating === 'butter'),
  },
  {
    id: 'inTheGroove',
    group: 'skill',
    measure: 'count',
    levels: [3, 5, 10],
    track: longestRun((f) => f.landing?.rating === 'butter' || f.landing?.rating === 'great'),
  },
  {
    id: 'deadCentre',
    group: 'skill',
    measure: 'count',
    levels: [1, 10, 50],
    track: count((f) => {
      const runway = f.landing?.runway;
      return runway != null && Math.abs(runway.centerlineOffsetM) <= 2;
    }),
  },
  {
    id: 'onTheNumbers',
    group: 'skill',
    measure: 'count',
    levels: [10, 50, 200],
    track: count((f) => {
      const runway = f.landing?.runway;
      return (
        runway != null &&
        runway.distancePastThresholdM >= 150 &&
        runway.distancePastThresholdM <= 600
      );
    }),
  },
  {
    id: 'captainsOnly',
    group: 'places',
    measure: 'count',
    levels: [2, 5, 8],
    track: distinct((f) => {
      const icao = arrival(f);
      return icao && CAPTAINS_ONLY_AIRPORTS.includes(icao) ? icao : null;
    }),
  },
  {
    id: 'thinAir',
    group: 'places',
    measure: 'elevation',
    levels: [5000, 8000, 12_000],
    track: (context) =>
      highest((f) => {
        const icao = arrival(f);
        return (icao && context.airport(icao)?.elevationFt) || 0;
      })(),
  },
  {
    id: 'passport',
    group: 'places',
    measure: 'count',
    levels: [5, 25, 75],
    track: (context) =>
      distinct((f) => {
        const icao = arrival(f);
        return icao ? context.airport(icao)?.country : null;
      })(),
  },
  {
    id: 'pinsOnTheMap',
    group: 'places',
    measure: 'count',
    levels: [25, 100, 500],
    track: distinct(arrival),
  },
  {
    id: 'typeRatings',
    group: 'feats',
    measure: 'count',
    levels: [5, 15, 40],
    track: distinct((f) => f.aircraft.icao?.toUpperCase()),
  },
  {
    id: 'nightRating',
    group: 'feats',
    measure: 'count',
    levels: [1, 25, 100],
    track: count(landedAtNight),
  },
  {
    id: 'longHaul',
    group: 'feats',
    measure: 'duration',
    levels: [6 * HOUR_S, 10 * HOUR_S, 14 * HOUR_S],
    track: highest((f) => f.airTimeSec),
  },
  {
    id: 'returnToField',
    group: 'feats',
    measure: 'count',
    levels: [1],
    hidden: true,
    track: count(
      (f) =>
        f.airTimeSec >= 2 * HOUR_S &&
        f.departure !== null &&
        f.departure.icao.toUpperCase() === arrival(f)
    ),
  },
  {
    id: 'touchAndGo',
    group: 'skill',
    measure: 'count',
    levels: [1],
    hidden: true,
    track: count((f) => f.landingCount >= 2),
  },
  {
    id: 'arcticChristmas',
    group: 'places',
    measure: 'count',
    levels: [1],
    hidden: true,
    track: count((f) => {
      if (arrival(f) !== 'EFRO') return false;
      const landed = new Date(f.landing?.at ?? f.endedAt ?? f.startedAt);
      return (
        landed.getUTCMonth() === 11 && (landed.getUTCDate() === 24 || landed.getUTCDate() === 25)
      );
    }),
  },
];
