import { describe, expect, it } from 'vitest';
import { frame } from '@/lib/flightRecorder/testFrames';
import type { FlightSummary } from '@/types/flightRecorder';
import type { Feet, Knots, Pounds, PoundsPerHour } from '@/types/units';
import {
  PerformanceCollector,
  type RecordedPerformance,
  completesType,
  draftFromRecorded,
  givesFuelPlanning,
  measuredType,
  measuredTypes,
  recordedStageKeys,
} from './recorded';
import type { AircraftPerformance } from './types';

const FT = 0.3048;
const KT = 0.514444;
const LB = 0.453592;
const FIELD_M = 100;

interface Leg {
  seconds: number;
  /** True airspeed, knots. */
  tasKt: number;
  vsFpm: number;
  /** Fuel flow, pounds per hour. */
  flowLbsH: number;
  onGround?: boolean;
}

interface State {
  simT: number;
  altM: number;
  fuelKg: number;
}

/** Feeds the collector one frame a second through the legs; returns the state at the end. */
function fly(
  collector: PerformanceCollector,
  legs: Leg[],
  start: State = { simT: 0, altM: FIELD_M, fuelKg: 5000 }
): State {
  let { simT, altM, fuelKg } = start;
  for (const leg of legs) {
    for (let i = 0; i < leg.seconds; i++) {
      simT += 1;
      altM += (leg.vsFpm * FT) / 60;
      fuelKg -= (leg.flowLbsH * LB) / 3600;
      const onGround = leg.onGround ?? false;
      collector.push(
        frame({
          simT,
          altM,
          aglM: onGround ? 0 : altM - FIELD_M + 20,
          fuelKg,
          tasMs: leg.tasKt * KT,
          groundspeedMs: leg.tasKt * KT,
          vsFpm: leg.vsFpm,
          fuelFlowKgSec: (leg.flowLbsH * LB) / 3600,
          onGroundAny: onGround,
        })
      );
    }
  }
  return { simT, altM, fuelKg };
}

const PARKED: Leg = { seconds: 120, tasKt: 0, vsFpm: 0, flowLbsH: 0, onGround: true };
const RUNUP: Leg = { seconds: 300, tasKt: 0, vsFpm: 0, flowLbsH: 12, onGround: true };
const TAXI: Leg = { seconds: 300, tasKt: 15, vsFpm: 0, flowLbsH: 12, onGround: true };
const CLIMB: Leg = { seconds: 600, tasKt: 80, vsFpm: 650, flowLbsH: 60 };
const CRUISE: Leg = { seconds: 1800, tasKt: 110, vsFpm: 0, flowLbsH: 48 };
const DESCENT: Leg = { seconds: 780, tasKt: 120, vsFpm: -500, flowLbsH: 30 };
const ROLLOUT: Leg = { seconds: 60, tasKt: 30, vsFpm: 0, flowLbsH: 12, onGround: true };

describe('PerformanceCollector', () => {
  it('measures each segment of a flight from parking to landing', () => {
    const collector = new PerformanceCollector();
    fly(collector, [PARKED, RUNUP, TAXI, CLIMB, CRUISE, DESCENT, ROLLOUT]);
    const recorded = collector.result()!;

    // Cruise is entered 2% below the cruise altitude, so the last seconds of the climb
    // and the first of the descent count as cruise.
    expect(recorded.climb!.speedKt).toBe(80);
    expect(recorded.climb!.verticalSpeedFpm).toBe(650);
    expect(recorded.climb!.fuelFlowLbsPerHour).toBe(60);
    expect(recorded.climb!.seconds).toBeGreaterThan(560);
    expect(recorded.climb!.seconds).toBeLessThanOrEqual(600);

    expect(recorded.cruise!.speedKt).toBeCloseTo(110, -1);
    expect(recorded.cruise!.fuelFlowLbsPerHour).toBeCloseTo(48, -1);
    expect(recorded.cruise!.seconds).toBeGreaterThanOrEqual(1800);
    // 100 m field, 600 s at 650 fpm.
    expect(recorded.cruise!.altitudeFt).toBe(6800);

    expect(recorded.descent!.speedKt).toBe(120);
    expect(recorded.descent!.verticalSpeedFpm).toBe(500);
    expect(recorded.descent!.fuelFlowLbsPerHour).toBe(30);

    // Run-up and taxi: 600 s at 12 lbs/h.
    expect(recorded.taxiFuelLbs).toBeCloseTo(2, 1);
    expect(recordedStageKeys(recorded)).toEqual(['climb', 'cruise', 'descent']);
  });

  it('counts a level-off on the way up as part of the climb', () => {
    const collector = new PerformanceCollector();
    fly(collector, [
      TAXI,
      { ...CLIMB, seconds: 300 },
      // Held level for four minutes below the cruise altitude.
      { seconds: 240, tasKt: 100, vsFpm: 0, flowLbsH: 50 },
      { ...CLIMB, seconds: 300 },
      CRUISE,
    ]);
    const climb = collector.result()!.climb!;
    // 6500 ft in about 14 minutes, not in 10.
    expect(climb.verticalSpeedFpm).toBeGreaterThan(450);
    expect(climb.verticalSpeedFpm).toBeLessThan(480);
    expect(climb.seconds).toBeGreaterThan(800);
  });

  it('splits the flight at the level flown longest', () => {
    const collector = new PerformanceCollector();
    fly(collector, [
      TAXI,
      CLIMB,
      { ...CRUISE, seconds: 400, tasKt: 100, flowLbsH: 52 },
      { ...CLIMB, seconds: 240 },
      { ...CRUISE, seconds: 2400, tasKt: 112, flowLbsH: 46 },
    ]);
    const recorded = collector.result()!;
    // 6500 ft then 2600 ft more.
    expect(recorded.cruise!.altitudeFt).toBe(9400);
    expect(recorded.cruise!.speedKt).toBe(112);
    expect(recorded.cruise!.fuelFlowLbsPerHour).toBe(46);
    // The first level is on the way up to it.
    expect(recorded.climb!.seconds).toBeGreaterThan(1200);
  });

  it('goes back to cruise after a dip below the cruise altitude', () => {
    const collector = new PerformanceCollector();
    fly(collector, [
      TAXI,
      CLIMB,
      { ...CRUISE, seconds: 900 },
      { ...DESCENT, seconds: 60 },
      { ...CLIMB, seconds: 46 },
      { ...CRUISE, seconds: 900 },
    ]);
    const recorded = collector.result()!;
    expect(recorded.cruise!.seconds).toBeGreaterThan(1800);
    // Only the time spent more than 2% under the cruise altitude.
    expect(recorded.descent!.seconds).toBeLessThan(90);
  });

  it('splits at the flight plan cruise altitude when the flight levelled there', () => {
    const collector = new PerformanceCollector();
    fly(collector, [
      TAXI,
      { ...CLIMB, seconds: 240 },
      // Held low for longer than the cruise lasts.
      { ...CRUISE, seconds: 1200, tasKt: 95, flowLbsH: 55 },
      { ...CLIMB, seconds: 360 },
      { ...CRUISE, seconds: 900 },
      DESCENT,
    ]);
    // 100 m field, 600 s at 650 fpm in all.
    const planned = collector.result(6800 as Feet)!;
    expect(planned.cruise!.altitudeFt).toBe(6800);
    expect(planned.cruise!.speedKt).toBeCloseTo(110, -1);
    expect(planned.cruise!.seconds).toBeLessThan(1000);
    expect(planned.climb!.seconds).toBeGreaterThan(1700);
    // Without the plan the long low level is taken for the cruise.
    expect(collector.result()!.cruise!.altitudeFt).toBe(2900);
  });

  it('falls back to the level flown when the plan altitude was never held', () => {
    const collector = new PerformanceCollector();
    fly(collector, [TAXI, CLIMB, CRUISE, DESCENT]);
    expect(collector.result(12000 as Feet)).toEqual(collector.result());
    // Climbed through it without levelling.
    expect(collector.result(4000 as Feet)).toEqual(collector.result());
  });

  it('reads altitude from the altimeter when the sim gives it', () => {
    const collector = new PerformanceCollector();
    for (let simT = 1; simT <= 900; simT++) {
      collector.push(frame({ simT, aglM: 2000, altM: 2500, indicatedAltFt: 8000 }));
    }
    expect(collector.result()!.cruise!.altitudeFt).toBe(8000);
  });

  it('measures nothing on a flight that never flew level', () => {
    const collector = new PerformanceCollector();
    fly(collector, [TAXI, { ...CLIMB, seconds: 200 }, { ...DESCENT, seconds: 260 }, ROLLOUT]);
    expect(collector.result()).toBeNull();
  });

  it('stops at the landing', () => {
    const collector = new PerformanceCollector();
    const landed = fly(collector, [TAXI, CLIMB, CRUISE, DESCENT, ROLLOUT]);
    const before = collector.result();
    // A second flight straight after, without parking.
    fly(collector, [CLIMB, { ...CRUISE, tasKt: 200 }], landed);
    expect(collector.result()).toEqual(before);
  });

  it('has no taxi fuel for a flight picked up in the air', () => {
    const collector = new PerformanceCollector();
    fly(collector, [{ ...CRUISE, seconds: 600 }, DESCENT], {
      simT: 0,
      altM: 2000,
      fuelKg: 5000,
    });
    const recorded = collector.result()!;
    expect(recorded.taxiFuelLbs).toBeNull();
    expect(recorded.climb).toBeNull();
    expect(recorded.cruise!.speedKt).toBe(110);
    expect(recorded.descent).not.toBeNull();
  });

  it('does not take fuel removed before engine start for taxi fuel', () => {
    const collector = new PerformanceCollector();
    collector.push(frame({ simT: 1, fuelKg: 5000, fuelFlowKgSec: 0, onGroundAny: true }));
    fly(collector, [TAXI, CLIMB, CRUISE], { simT: 2, altM: FIELD_M, fuelKg: 3000 });
    // 300 s at 12 lbs/h, counted from the first fuel flow.
    expect(collector.result()!.taxiFuelLbs).toBeCloseTo(1, 1);
  });

  it('skips paused and replay frames', () => {
    const collector = new PerformanceCollector();
    const at = fly(collector, [TAXI, CLIMB, { ...CRUISE, seconds: 600 }]);
    collector.push(frame({ simT: at.simT + 1, paused: true, tasMs: 0, altM: 0 }));
    collector.push(frame({ simT: at.simT + 2, replay: true, tasMs: 0, altM: 0 }));
    fly(collector, [{ ...CRUISE, seconds: 600 }], { ...at, simT: at.simT + 2 });
    const cruise = collector.result()!.cruise!;
    expect(cruise.speedKt).toBeCloseTo(110, -1);
    expect(cruise.fuelFlowLbsPerHour).toBeCloseTo(48, -1);
  });

  it('measures nothing without a true airspeed, a fuel flow or a fuel quantity', () => {
    for (const missing of [{ tasMs: null }, { fuelFlowKgSec: null }, { fuelKg: null }]) {
      const collector = new PerformanceCollector();
      for (let simT = 1; simT <= 900; simT++) {
        collector.push(frame({ simT, aglM: 2000, altM: 2500, ...missing }));
      }
      expect(collector.result()).toBeNull();
    }
  });

  it('starts over when another flight is loaded', () => {
    const collector = new PerformanceCollector();
    fly(collector, [TAXI, CLIMB, { ...CRUISE, tasKt: 200 }]);
    // The sim clock restarts.
    fly(collector, [TAXI, CLIMB, CRUISE]);
    expect(collector.result()!.cruise!.speedKt).toBeCloseTo(110, -1);
  });
});

describe('measuredTypes', () => {
  const stage = (seconds: number, speedKt: number) => ({
    seconds,
    speedKt,
    fuelFlowLbsPerHour: speedKt / 2,
    verticalSpeedFpm: speedKt * 5,
  });
  const whole = (speedKt: number, cruiseSeconds = 1800) => ({
    climb: stage(600, speedKt - 20),
    cruise: { ...stage(cruiseSeconds, speedKt), altitudeFt: 6500 },
    descent: stage(600, speedKt + 10),
    taxiFuelLbs: 6,
  });
  let n = 0;
  const flight = (icao: string | null, overrides: Partial<FlightSummary> = {}) =>
    ({
      id: `f${++n}`,
      status: 'complete',
      aircraft: { icao, name: null, livery: null },
      performance: whole(100),
      ...overrides,
    }) as FlightSummary;

  it('lists each measured type once, sorted, with the newest name', () => {
    const flights = [
      flight('tbm9', { aircraft: { icao: 'tbm9', name: 'TBM 900', livery: null } }),
      flight('C172'),
      flight('C172', { status: 'active' }),
      flight('TBM9', { aircraft: { icao: 'TBM9', name: 'Old name', livery: null } }),
      flight(null),
      flight('B738', { performance: null }),
      flight('B738', { performance: undefined }),
    ];
    expect(measuredTypes(flights).map((m) => [m.icao, m.name, m.flights])).toEqual([
      ['C172', 'C172', 1],
      ['TBM9', 'TBM 900', 2],
    ]);
  });

  it('averages a stage over the flights by the time each spent in it', () => {
    const flights = [
      flight('C172', { performance: whole(120, 3600) }),
      flight('C172', { performance: whole(100, 1200) }),
    ];
    const type = measuredType(flights, ' c172')!;
    // 3600 s at 120 kt and 1200 s at 100 kt.
    expect(type.performance.cruise!.speedKt).toBe(115);
    expect(type.performance.cruise!.fuelFlowLbsPerHour).toBe(58);
    expect(type.performance.cruise!.seconds).toBe(4800);
    expect(type.performance.cruise!.altitudeFt).toBe(6500);
    expect(type.performance.climb!.verticalSpeedFpm).toBe(450);
    expect(type.performance.taxiFuelLbs).toBe(6);
    expect(type.seconds).toBe(4800 + 1200 + 1200);
    expect(type.missing).toEqual([]);
  });

  it('fills a stage one flight missed from another', () => {
    const flights = [
      flight('C172', { performance: { ...whole(110), climb: null, taxiFuelLbs: null } }),
      flight('C172', { performance: { ...whole(100), cruise: null, descent: null } }),
    ];
    const type = measuredType(flights, 'C172')!;
    expect(type.missing).toEqual([]);
    expect(type.performance.climb!.speedKt).toBe(80);
    expect(type.performance.cruise!.speedKt).toBe(110);
    expect(type.performance.taxiFuelLbs).toBe(6);
  });

  it('says what is still to fly', () => {
    const noDescent = flight('C172', { performance: { ...whole(100), descent: null } });
    expect(measuredType([noDescent], 'C172')!.missing).toEqual(['descent']);
    // A cruise of two minutes is not yet a cruise figure.
    const shortCruise = flight('C172', { performance: whole(100, 120) });
    expect(measuredType([shortCruise], 'C172')!.missing).toEqual(['cruise']);
    // Two short cruises add up.
    const twice = [shortCruise, flight('C172', { performance: whole(100, 200) })];
    expect(measuredType(twice, 'C172')!.missing).toEqual([]);
  });

  it('finds nothing for another type or an empty one', () => {
    expect(measuredType([flight('C172')], 'A320')).toBeNull();
    expect(measuredType([flight('C172')], '')).toBeNull();
  });

  it('names the flight that completed its type, once', () => {
    const first = flight('C172', { performance: { ...whole(100), descent: null } });
    const second = flight('C172', { performance: { ...whole(100), climb: null } });
    const third = flight('C172');
    expect(completesType([first], first.id)).toBe(false);
    expect(completesType([second, first], second.id)).toBe(true);
    expect(completesType([third, second, first], third.id)).toBe(false);
    expect(completesType([third], third.id)).toBe(true);
    expect(completesType([third], 'unknown')).toBe(false);
  });
});

describe('draftFromRecorded', () => {
  const seed = {
    aircraftType: 'C172',
    name: 'Cessna 172',
    usableFuelLbs: 318 as Pounds,
    fuelType: 'avgas' as const,
  };
  const recorded = (() => {
    const collector = new PerformanceCollector();
    // Picked up at cruise: no climb, no taxi.
    fly(collector, [{ ...CRUISE, seconds: 600 }, DESCENT], { simT: 0, altM: 2000, fuelKg: 5000 });
    return collector.result()!;
  })();

  it('starts a new profile with the recorded stages and leaves the others empty', () => {
    const draft = draftFromRecorded(null, recorded, seed);
    expect(draft.aircraftType).toBe('C172');
    expect(draft.name).toBe('Cessna 172');
    expect(draft.fuelType).toBe('avgas');
    expect(draft.usableFuelLbs).toBe(318);
    expect(draft.cruise.speedKt).toBe(recorded.cruise!.speedKt);
    expect(draft.descent.verticalSpeedFpm).toBe(recorded.descent!.verticalSpeedFpm);
    expect(draft.descent.fuelFlowLbsPerHour).toBe(recorded.descent!.fuelFlowLbsPerHour);
    expect(draft.climb.speedKt).toBe(0);
    expect(draft.climb.fuelFlowLbsPerHour).toBe(0);
    expect(draft.taxiFuelLbs).toBe(0);
  });

  it('keeps what an existing profile has that the flight did not measure', () => {
    const base: AircraftPerformance = {
      ...draftFromRecorded(null, recorded, seed),
      name: 'My 172',
      contingencyPercent: 5,
      minRunwayLengthFt: 1500,
      taxiFuelLbs: 8 as Pounds,
      cruise: { speedKt: 105 as Knots, fuelFlowLbsPerHour: 50 as PoundsPerHour },
      climb: {
        speedKt: 70 as Knots,
        verticalSpeedFpm: 500,
        fuelFlowLbsPerHour: 70 as PoundsPerHour,
      },
    };
    const draft = draftFromRecorded(base, recorded, seed);
    expect(draft.name).toBe('My 172');
    expect(draft.contingencyPercent).toBe(5);
    expect(draft.minRunwayLengthFt).toBe(1500);
    expect(draft.taxiFuelLbs).toBe(8);
    expect(draft.climb).toEqual(base.climb);
    expect(draft.cruise.speedKt).toBe(recorded.cruise!.speedKt);
  });
});

const fullStage = { seconds: 600, speedKt: 100, fuelFlowLbsPerHour: 50, verticalSpeedFpm: 600 };
const full: RecordedPerformance = {
  climb: fullStage,
  cruise: { ...fullStage, altitudeFt: 6500 },
  descent: fullStage,
  taxiFuelLbs: 2,
};

function endedFlight(id: string, overrides: Partial<FlightSummary> = {}): FlightSummary {
  return {
    id,
    status: 'complete',
    aircraft: { icao: 'c172', name: 'Cessna 172', livery: null },
    performance: full,
    ...overrides,
  } as FlightSummary;
}

describe('givesFuelPlanning', () => {
  const none = () => false;

  it('is the flight that completed the figures of a type with no profile', () => {
    const ended = endedFlight('b');
    expect(givesFuelPlanning([ended], ended, none)).toBe(true);
  });

  it('looks the type up in upper case and stays quiet when it has a profile', () => {
    const ended = endedFlight('b');
    expect(givesFuelPlanning([ended], ended, (icao) => icao === 'C172')).toBe(false);
  });

  it('stays quiet while a stage is still missing', () => {
    const ended = endedFlight('b', { performance: { ...full, descent: null } });
    expect(givesFuelPlanning([ended], ended, none)).toBe(false);
  });

  it('stays quiet when the type was complete before this flight', () => {
    const ended = endedFlight('b');
    expect(givesFuelPlanning([ended, endedFlight('a')], ended, none)).toBe(false);
  });

  it('stays quiet for a flight of an unknown type or one that measured nothing', () => {
    const unknown = endedFlight('b', { aircraft: { icao: null, name: 'X', livery: null } });
    expect(givesFuelPlanning([unknown], unknown, none)).toBe(false);
    const empty = endedFlight('b', { performance: null });
    expect(givesFuelPlanning([empty], empty, none)).toBe(false);
  });
});
