import { describe, expect, it } from 'vitest';
import type { FlightSummary, LandingReport } from '@/types/flightRecorder';
import { ACHIEVEMENTS, type AchievementContext } from './definitions';
import { achievementsSnapshot, evaluateAchievements } from './evaluate';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 5, 12);

function landing(overrides: Partial<LandingReport> = {}): LandingReport {
  return {
    at: START,
    lat: 36.69,
    lon: 3.21,
    headingDeg: 230,
    groundspeedKt: 130,
    touchdownRateFpm: -180,
    indicatedRateFpm: -190,
    peakG: 1.3,
    pitchDeg: 3,
    rollDeg: 0,
    pitchRateDegSec: 0,
    flare: 'veryGood',
    noseRateDegSec: null,
    floatSec: 5,
    bounces: 0,
    bounceRatesFpm: [],
    rating: 'great',
    runway: null,
    ...overrides,
  };
}

let nextId = 0;
function flight(overrides: Partial<FlightSummary> = {}): FlightSummary {
  nextId += 1;
  const startedAt = overrides.startedAt ?? START + nextId * DAY;
  return {
    id: `f${nextId}`,
    startedAt,
    endedAt: startedAt + 3_600_000,
    status: 'complete',
    aircraft: { icao: 'B738', name: 'Boeing 737-800', livery: null },
    departure: { icao: 'DAAG', name: 'Algiers' },
    arrival: { icao: 'LFML', name: 'Marseille' },
    blockTimeSec: 4000,
    airTimeSec: 3600,
    distanceNm: 400,
    maxAltFt: 36_000,
    maxGroundspeedKt: 450,
    fuelStartKg: null,
    fuelEndKg: null,
    landing: landing({ at: startedAt + 3_500_000 }),
    landingCount: 1,
    pointCount: 100,
    preview: [],
    ...overrides,
  };
}

const context: AchievementContext = {
  airport: (icao) =>
    ({
      DAAG: { elevationFt: 81, country: 'Algeria' },
      LFML: { elevationFt: 74, country: 'France' },
      VNLK: { elevationFt: 9335, country: 'Nepal' },
      LOWI: { elevationFt: 1905, country: 'Austria' },
    })[icao] ?? null,
};

const levelsOf = (crossings: { id: string; level: number }[], id: string) =>
  crossings.filter((c) => c.id === id).map((c) => c.level);

describe('evaluateAchievements', () => {
  it('gives every achievement a value of zero for an empty logbook', () => {
    const { values, crossings } = evaluateAchievements([], context);
    expect(crossings).toEqual([]);
    for (const definition of ACHIEVEMENTS) expect(values[definition.id]).toBe(0);
  });

  it('leaves out flights that were interrupted or never landed', () => {
    const { values } = evaluateAchievements(
      [
        flight({ status: 'aborted' }),
        flight({ status: 'active' }),
        flight({ landing: null, landingCount: 0 }),
        flight(),
      ],
      context
    );
    expect(values.clearedToLand).toBe(1);
    expect(values.stripes).toBe(3600);
  });

  it('names the flight that reached each level, whatever order the logbook is in', () => {
    const flights = Array.from({ length: 12 }, (_, i) =>
      flight({ startedAt: START + i * DAY, airTimeSec: 3600 })
    );
    const { crossings } = evaluateAchievements([...flights].reverse(), context);
    const stripes = crossings.filter((c) => c.id === 'stripes');
    expect(stripes).toEqual([
      { id: 'stripes', level: 1, flightId: flights[9]!.id, at: flights[9]!.endedAt },
    ]);
  });

  it('reaches two levels on one flight when the value jumps past both', () => {
    const { crossings } = evaluateAchievements([flight({ airTimeSec: 101 * 3600 })], context);
    expect(levelsOf(crossings, 'stripes')).toEqual([1, 2]);
    expect(levelsOf(crossings, 'longHaul')).toEqual([1, 2, 3]);
  });

  it('counts butter landings and the longest run of good ones', () => {
    const ratings = ['great', 'butter', 'great', 'hard', 'butter', 'great'] as const;
    const { values, crossings } = evaluateAchievements(
      ratings.map((rating) => flight({ landing: landing({ rating }) })),
      context
    );
    expect(values.greaser).toBe(2);
    expect(values.inTheGroove).toBe(3);
    expect(levelsOf(crossings, 'inTheGroove')).toEqual([1]);
  });

  it('judges the touchdown point only when the runway was identified', () => {
    const on = (distancePastThresholdM: number, centerlineOffsetM: number) =>
      landing({
        runway: {
          icao: 'LFML',
          airportName: 'Marseille',
          runway: '13L',
          runwayLengthM: 3500,
          distancePastThresholdM,
          centerlineOffsetM,
        },
      });
    const { values } = evaluateAchievements(
      [
        flight({ landing: on(400, -1.5) }),
        flight({ landing: on(700, 2.5) }),
        flight({ landing: on(150, 2) }),
        flight(),
      ],
      context
    );
    expect(values.deadCentre).toBe(2);
    expect(values.onTheNumbers).toBe(2);
  });

  it('counts places by arrival airport, with elevation and country from the database', () => {
    const { values, crossings } = evaluateAchievements(
      [
        flight({ arrival: { icao: 'LFML', name: '' } }),
        flight({ arrival: { icao: 'lfml', name: '' } }),
        flight({ arrival: { icao: 'VNLK', name: '' } }),
        flight({ arrival: { icao: 'LOWI', name: '' } }),
        flight({ arrival: { icao: 'ZZZZ', name: '' } }),
        flight({ arrival: null }),
      ],
      context
    );
    expect(values.pinsOnTheMap).toBe(4);
    expect(values.passport).toBe(3);
    expect(values.thinAir).toBe(9335);
    expect(levelsOf(crossings, 'thinAir')).toEqual([1, 2]);
    expect(values.captainsOnly).toBe(2);
    expect(levelsOf(crossings, 'captainsOnly')).toEqual([1]);
  });

  it('counts weeks in a row and starts again after a week without a flight', () => {
    const week = 7 * DAY;
    const starts = [0, 1, 2, 2, 4, 5, 6, 7].map((w) => START + w * week);
    const { values } = evaluateAchievements(
      starts.map((startedAt) => flight({ startedAt })),
      context
    );
    expect(values.stayCurrent).toBe(4);
  });

  it('knows night from the sun at the touchdown', () => {
    // Algiers, 5 January: 12:00 UTC is day, 22:00 UTC is night.
    const { values } = evaluateAchievements(
      [
        flight({ landing: landing({ at: Date.UTC(2026, 0, 5, 12) }) }),
        flight({ landing: landing({ at: Date.UTC(2026, 0, 5, 22) }) }),
      ],
      context
    );
    expect(values.nightRating).toBe(1);
  });

  it('earns the hidden ones', () => {
    const { crossings } = evaluateAchievements(
      [
        flight({ airTimeSec: 2 * 3600, arrival: { icao: 'DAAG', name: '' } }),
        flight({ landingCount: 3 }),
        flight({
          arrival: { icao: 'EFRO', name: 'Rovaniemi' },
          landing: landing({ at: Date.UTC(2026, 11, 24, 15) }),
        }),
      ],
      context
    );
    expect(levelsOf(crossings, 'returnToField')).toEqual([1]);
    expect(levelsOf(crossings, 'touchAndGo')).toEqual([1]);
    expect(levelsOf(crossings, 'arcticChristmas')).toEqual([1]);
  });
});

describe('achievementsSnapshot', () => {
  const zero = evaluateAchievements([], context).values;

  it('keeps a level held on disk when the logbook no longer reaches it', () => {
    const snapshot = achievementsSnapshot(zero, [
      { id: 'greaser', level: 1, at: 1, flightId: 'gone' },
      { id: 'greaser', level: 2, at: 2, flightId: 'gone' },
    ]);
    const greaser = snapshot.achievements.find((a) => a.id === 'greaser')!;
    expect(greaser.level).toBe(2);
    expect(greaser.value).toBe(0);
    expect(greaser.earned.map((e) => e.level)).toEqual([1, 2]);
  });

  it('shows a hidden achievement only once it is earned', () => {
    const hidden = ACHIEVEMENTS.filter((d) => d.hidden).length;
    const before = achievementsSnapshot(zero, []);
    expect(before.hiddenLeft).toBe(hidden);
    expect(before.achievements.some((a) => a.hidden)).toBe(false);

    const after = achievementsSnapshot(zero, [
      { id: 'touchAndGo', level: 1, at: 1, flightId: 'f' },
    ]);
    expect(after.hiddenLeft).toBe(hidden - 1);
    expect(after.achievements.find((a) => a.id === 'touchAndGo')?.level).toBe(1);
  });

  it('ignores entries it does not know and levels above the top one', () => {
    const snapshot = achievementsSnapshot(zero, [
      { id: 'fromANewerRelease', level: 1, at: 1, flightId: null },
      { id: 'greaser', level: 9, at: 1, flightId: null },
    ]);
    expect(snapshot.achievements.find((a) => a.id === 'greaser')?.level).toBe(0);
  });
});
