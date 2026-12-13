/**
 * An aircraft's planning figures measured from a flight: for climb, cruise and descent the
 * true airspeed, the vertical speed and the fuel flow the sim reports, averaged by time
 * over the whole segment, and the fuel burned from engine start to takeoff.
 *
 * The flight is read in one pass, parking to parking:
 *   taxi     on the ground with fuel flowing
 *   climb    from flying until the cruise altitude is reached
 *   cruise   at the cruise altitude or above; a dip below it is descent until it comes back
 *   descent  below the cruise altitude, until the aircraft is no longer flying
 * A level-off on the way up or down belongs to its segment, so the averages are what the
 * climb and the descent really took. Collection ends at the landing.
 *
 * The cruise altitude is the flight plan's when the flight levelled at it, else the level
 * the flight spent the most time at. Without one (a flight that never levelled) there are
 * no segments and nothing is measured. Altitudes are the altimeter's, as a cruise level is
 * flown, or above sea level when the sim gives no altimeter reading.
 */
import type { SimFrame } from '@/lib/flightRecorder/frames';
import { FEET_PER_METER, KG_TO_LBS, KNOTS_PER_MPS } from '@/lib/utils/units/constants';
import type { FlightSummary } from '@/types/flightRecorder';
import type { Feet, FeetPerMinute, Knots, Pounds, PoundsPerHour, Seconds } from '@/types/units';
import type { ProfileSeed, StageKey } from './profileForm';
import type { AircraftPerformance, FuelType } from './types';

export interface RecordedLevelStage {
  /** Sim seconds the figures are averaged over. */
  seconds: Seconds;
  /** Mean true airspeed. */
  speedKt: Knots;
  fuelFlowLbsPerHour: PoundsPerHour;
}

export interface RecordedVerticalStage extends RecordedLevelStage {
  /** Mean vertical speed over the segment; positive for the descent too. */
  verticalSpeedFpm: FeetPerMinute;
}

export interface RecordedCruiseStage extends RecordedLevelStage {
  /** The cruise altitude the segments were split at. */
  altitudeFt: Feet;
}

export interface RecordedPerformance {
  /** Null for a segment the flight never entered. */
  climb: RecordedVerticalStage | null;
  cruise: RecordedCruiseStage | null;
  descent: RecordedVerticalStage | null;
  /** Burned on the ground from the first fuel flow to takeoff; null for a start in the air. */
  taxiFuelLbs: Pounds | null;
}

/** Samples are taken no closer together than this. */
const SAMPLE_S = 0.5;
/** Faster than this up or down is climbing or descending. */
const VERTICAL_FPM = 150;
/** Below this the engines are not burning: pounds per hour. */
const FUEL_FLOW_PPH = 1;
/** Flying is off the ground, faster and higher than this. */
const FLYING_GS_KT = 10;
const FLYING_AGL_FT = 10;
/**
 * The cruise altitude is entered, and left again, this far below it: the fraction of the
 * altitude, or the floor when that is more.
 */
const CRUISE_BUFFER = 0.02;
const CRUISE_BUFFER_MIN_FT = 200;
/** Level flight this close to the plan's cruise altitude is the plan's cruise being flown. */
const AT_CRUISE_BUFFER = 0.01;
/** Level flight is counted per band this high to find the level flown longest. */
const LEVEL_BAND_FT = 2 * CRUISE_BUFFER_MIN_FT;

interface Sample {
  /** Sim seconds since the sample before it. */
  dt: number;
  altFt: number;
  vsFpm: number;
  tasKt: number;
  flowPph: number;
}

const STAGES: readonly StageKey[] = ['climb', 'cruise', 'descent'];

type Segment = 'none' | 'climb' | 'cruise' | 'descent';

interface Sums {
  seconds: number;
  tas: number;
  vs: number;
  flow: number;
}

const emptySums = (): Sums => ({ seconds: 0, tas: 0, vs: 0, flow: 0 });

function level(sums: Sums): RecordedLevelStage {
  return {
    seconds: Math.round(sums.seconds) as Seconds,
    speedKt: Math.round(sums.tas / sums.seconds) as Knots,
    fuelFlowLbsPerHour: Math.round(sums.flow / sums.seconds) as PoundsPerHour,
  };
}

function vertical(sums: Sums): RecordedVerticalStage {
  return {
    ...level(sums),
    verticalSpeedFpm: Math.round(Math.abs(sums.vs / sums.seconds)) as FeetPerMinute,
  };
}

/** The mean altitude of the level band the samples spent the most time in; null without one. */
function flownCruiseAltitude(samples: Sample[]): number | null {
  const bands = new Map<number, { seconds: number; altSeconds: number }>();
  for (const s of samples) {
    if (Math.abs(s.vsFpm) > VERTICAL_FPM) continue;
    const key = Math.round(s.altFt / LEVEL_BAND_FT);
    const band = bands.get(key) ?? { seconds: 0, altSeconds: 0 };
    band.seconds += s.dt;
    band.altSeconds += s.altFt * s.dt;
    bands.set(key, band);
  }
  let best: { seconds: number; altSeconds: number } | null = null;
  for (const band of bands.values()) {
    if (band.seconds > 0 && (!best || band.seconds > best.seconds)) best = band;
  }
  return best ? best.altSeconds / best.seconds : null;
}

/** Whether the samples hold level flight at the planned cruise altitude. */
function levelledAt(samples: Sample[], planFt: number): boolean {
  const buffer = Math.max(planFt * AT_CRUISE_BUFFER, CRUISE_BUFFER_MIN_FT);
  return samples.some(
    (s) => Math.abs(s.vsFpm) <= VERTICAL_FPM && Math.abs(s.altFt - planFt) < buffer
  );
}

/**
 * Fed every frame from before engine start to after the landing. Frames while paused or
 * in replay, and frames without a true airspeed, a fuel flow or a fuel quantity, are not
 * flight data and are skipped.
 */
export class PerformanceCollector {
  private lastT: number | null = null;
  /** Fuel on board when fuel first flowed. */
  private startFuelLbs: number | null = null;
  private taxiFuelLbs: number | null = null;
  private wasOnGround = false;
  private hasFlown = false;
  private finished = false;
  /** The airborne part of the flight, takeoff to landing. */
  private samples: Sample[] = [];

  push(frame: SimFrame): void {
    if (this.finished || frame.paused || frame.replay) return;
    if (frame.tasMs === null || frame.fuelFlowKgSec === null || frame.fuelKg === null) return;
    // The sim clock went back: another flight was loaded.
    if (this.lastT !== null && frame.simT < this.lastT) this.restart();
    const dt = this.lastT === null ? 0 : frame.simT - this.lastT;
    if (this.lastT !== null && dt < SAMPLE_S) return;
    this.lastT = frame.simT;

    const flowPph = frame.fuelFlowKgSec * KG_TO_LBS * 3600;
    const fuelLbs = frame.fuelKg * KG_TO_LBS;
    const burning = flowPph > FUEL_FLOW_PPH;
    const flying =
      !frame.onGroundAny &&
      frame.groundspeedMs * KNOTS_PER_MPS > FLYING_GS_KT &&
      frame.aglM * FEET_PER_METER > FLYING_AGL_FT;

    // Waiting for fuel flow keeps a change of fuel before the flight out of the burn.
    if (this.startFuelLbs === null && burning) this.startFuelLbs = fuelLbs;

    if (!flying) {
      if (this.hasFlown) {
        this.finished = true;
      } else if (frame.onGroundAny) {
        this.wasOnGround = true;
        if (burning && this.startFuelLbs !== null) {
          this.taxiFuelLbs = this.startFuelLbs - fuelLbs;
        }
      }
      return;
    }

    this.hasFlown = true;
    this.samples.push({
      dt,
      altFt: frame.indicatedAltFt ?? frame.altM * FEET_PER_METER,
      vsFpm: frame.vsFpm,
      tasKt: frame.tasMs * KNOTS_PER_MPS,
      flowPph,
    });
  }

  private restart(): void {
    this.lastT = null;
    this.startFuelLbs = null;
    this.taxiFuelLbs = null;
    this.wasOnGround = false;
    this.hasFlown = false;
    this.samples = [];
  }

  /**
   * What the flight measured so far; null without a cruise altitude to split it at.
   * `planCruiseFt` is the cruise altitude of the flight plan loaded, when there is one.
   */
  result(planCruiseFt: Feet | null = null): RecordedPerformance | null {
    const cruiseAltFt =
      planCruiseFt !== null && planCruiseFt > 0 && levelledAt(this.samples, planCruiseFt)
        ? planCruiseFt
        : flownCruiseAltitude(this.samples);
    if (cruiseAltFt === null) return null;
    const floorFt = cruiseAltFt - Math.max(cruiseAltFt * CRUISE_BUFFER, CRUISE_BUFFER_MIN_FT);

    const sums = { climb: emptySums(), cruise: emptySums(), descent: emptySums() };
    let segment: Segment = 'none';
    for (const s of this.samples) {
      const atCruise = s.altFt >= floorFt;
      switch (segment) {
        case 'none':
          // Taken off from the ground, or picked up in the air.
          if (this.wasOnGround) segment = atCruise ? 'cruise' : 'climb';
          else if (atCruise) segment = 'cruise';
          else if (s.vsFpm > VERTICAL_FPM) segment = 'climb';
          else if (s.vsFpm < -VERTICAL_FPM) segment = 'descent';
          break;
        case 'climb':
          if (atCruise) segment = 'cruise';
          break;
        case 'cruise':
          if (!atCruise) segment = 'descent';
          break;
        case 'descent':
          if (atCruise) segment = 'cruise';
          break;
      }
      if (segment === 'none') continue;
      const into = sums[segment];
      into.seconds += s.dt;
      into.tas += s.tasKt * s.dt;
      into.vs += s.vsFpm * s.dt;
      into.flow += s.flowPph * s.dt;
    }

    return {
      climb: sums.climb.seconds > 0 ? vertical(sums.climb) : null,
      cruise:
        sums.cruise.seconds > 0
          ? { ...level(sums.cruise), altitudeFt: (Math.round(cruiseAltFt / 100) * 100) as Feet }
          : null,
      descent: sums.descent.seconds > 0 ? vertical(sums.descent) : null,
      taxiFuelLbs:
        this.taxiFuelLbs !== null && this.taxiFuelLbs > 0
          ? ((Math.round(this.taxiFuelLbs * 10) / 10) as Pounds)
          : null,
    };
  }
}

/** A type's figures are complete once every stage is measured and the cruise lasted this long. */
export const COMPLETE_MIN_CRUISE_S = 300;

/** What the pilot's flights in one aircraft type measured, taken together. */
export interface MeasuredType {
  /** ICAO type designator, upper case. */
  icao: string;
  /** The aircraft's name on the newest flight; the type when it has none. */
  name: string;
  /** Each stage averaged over every flight that flew it, weighted by the time in it. */
  performance: RecordedPerformance;
  /** Flights the figures come from. */
  flights: number;
  /** The newest of them, to open in the logbook. */
  lastFlightId: string;
  /** Time in climb, cruise and descent the figures are averaged over. */
  seconds: Seconds;
  /** What is still to fly before the planner uses the figures; empty when complete. */
  missing: StageKey[];
}

type AnyStage = RecordedLevelStage & { verticalSpeedFpm?: FeetPerMinute; altitudeFt?: Feet };

/** One stage over several flights: every figure weighted by the seconds it was measured over. */
function combineStage<T extends AnyStage>(stages: T[]): T | null {
  const seconds = stages.reduce((sum, stage) => sum + stage.seconds, 0);
  if (seconds <= 0) return null;
  const mean = (pick: (stage: T) => number) =>
    stages.reduce((sum, stage) => sum + pick(stage) * stage.seconds, 0) / seconds;
  const combined: AnyStage = {
    seconds: seconds as Seconds,
    speedKt: Math.round(mean((stage) => stage.speedKt)) as Knots,
    fuelFlowLbsPerHour: Math.round(mean((stage) => stage.fuelFlowLbsPerHour)) as PoundsPerHour,
  };
  if (stages[0]!.verticalSpeedFpm !== undefined) {
    combined.verticalSpeedFpm = Math.round(
      mean((stage) => stage.verticalSpeedFpm ?? 0)
    ) as FeetPerMinute;
  }
  if (stages[0]!.altitudeFt !== undefined) {
    combined.altitudeFt = (Math.round(mean((stage) => stage.altitudeFt ?? 0) / 100) * 100) as Feet;
  }
  return combined as T;
}

function present<T>(value: T | null): value is T {
  return value !== null;
}

function combine(
  icao: string,
  name: string,
  lastFlightId: string,
  measured: RecordedPerformance[]
): MeasuredType {
  const taxi = measured.map((m) => m.taxiFuelLbs).filter(present);
  const performance: RecordedPerformance = {
    climb: combineStage(measured.map((m) => m.climb).filter(present)),
    cruise: combineStage(measured.map((m) => m.cruise).filter(present)),
    descent: combineStage(measured.map((m) => m.descent).filter(present)),
    taxiFuelLbs: taxi.length
      ? ((Math.round((taxi.reduce((sum, lbs) => sum + lbs, 0) / taxi.length) * 10) / 10) as Pounds)
      : null,
  };
  const missing = STAGES.filter((stage) => {
    const figures = performance[stage];
    return !figures || (stage === 'cruise' && figures.seconds < COMPLETE_MIN_CRUISE_S);
  });
  const seconds = STAGES.reduce((sum, stage) => sum + (performance[stage]?.seconds ?? 0), 0);
  return {
    icao,
    name,
    performance,
    flights: measured.length,
    lastFlightId,
    seconds: seconds as Seconds,
    missing,
  };
}

/**
 * Every type the pilot has flown and measured, sorted by type; `flights` is the logbook
 * list, newest first. A flight still in progress does not count.
 */
export function measuredTypes(flights: readonly FlightSummary[]): MeasuredType[] {
  const byType = new Map<
    string,
    { name: string; lastFlightId: string; measured: RecordedPerformance[] }
  >();
  for (const flight of flights) {
    const icao = flight.aircraft.icao?.trim().toUpperCase();
    if (!icao || flight.status === 'active' || !flight.performance) continue;
    const entry = byType.get(icao) ?? {
      name: flight.aircraft.name ?? icao,
      lastFlightId: flight.id,
      measured: [],
    };
    entry.measured.push(flight.performance);
    byType.set(icao, entry);
  }
  return [...byType.entries()]
    .map(([icao, { name, lastFlightId, measured }]) => combine(icao, name, lastFlightId, measured))
    .sort((a, b) => a.icao.localeCompare(b.icao));
}

/** What the pilot's flights measured of one type; null when none measured anything. */
export function measuredType(
  flights: readonly FlightSummary[],
  icaoType: string
): MeasuredType | null {
  const icao = icaoType.trim().toUpperCase();
  if (!icao) return null;
  return measuredTypes(flights).find((type) => type.icao === icao) ?? null;
}

/**
 * Whether this flight is the one that completed its type's figures: complete with it,
 * not without it. The moment the planner starts to plan fuel for the type.
 */
export function completesType(flights: readonly FlightSummary[], flightId: string): boolean {
  const flight = flights.find((f) => f.id === flightId);
  const icao = flight?.aircraft.icao;
  if (!flight || !icao) return false;
  const withIt = measuredType(flights, icao);
  if (!withIt || withIt.missing.length > 0) return false;
  const before = measuredType(
    flights.filter((f) => f.id !== flightId),
    icao
  );
  return !before || before.missing.length > 0;
}

/**
 * The profile the planner flies a measured type with: its figures and nothing else. The
 * tanks come from the aircraft, the fuel policy from the planner settings.
 */
export function measuredProfile(type: MeasuredType, fuelType: FuelType): AircraftPerformance {
  return draftFromRecorded(null, type.performance, {
    aircraftType: type.icao,
    name: type.name,
    usableFuelLbs: null,
    fuelType,
  });
}

/** The stages a flight measured, in flying order. */
export function recordedStageKeys(recorded: RecordedPerformance): StageKey[] {
  return STAGES.filter((stage) => recorded[stage] !== null);
}

/**
 * A profile to review in the editor: the measured stages over `base` (the type's current
 * profile), or over an empty profile of `seed` when the type has none. A stage the flight
 * did not measure keeps the base figures, or stays empty (zero) for the pilot to fill in.
 */
export function draftFromRecorded(
  base: AircraftPerformance | null,
  recorded: RecordedPerformance,
  seed: ProfileSeed
): AircraftPerformance {
  const start: AircraftPerformance = base ?? {
    name: seed.name,
    aircraftType: seed.aircraftType,
    description: '',
    fuelType: seed.fuelType,
    fuelAsVolume: false,
    usableFuelLbs: seed.usableFuelLbs ?? (0 as Pounds),
    reserveFuelLbs: 0 as Pounds,
    taxiFuelLbs: 0 as Pounds,
    extraFuelLbs: 0 as Pounds,
    contingencyPercent: 0,
    minRunwayLengthFt: 0 as Feet,
    runwayType: 'HARD',
    climb: {
      speedKt: 0 as Knots,
      verticalSpeedFpm: 0 as FeetPerMinute,
      fuelFlowLbsPerHour: 0 as PoundsPerHour,
    },
    cruise: { speedKt: 0 as Knots, fuelFlowLbsPerHour: 0 as PoundsPerHour },
    descent: {
      speedKt: 0 as Knots,
      verticalSpeedFpm: 0 as FeetPerMinute,
      fuelFlowLbsPerHour: 0 as PoundsPerHour,
    },
    alternate: { speedKt: 0 as Knots, fuelFlowLbsPerHour: 0 as PoundsPerHour },
  };
  const stage = ({ speedKt, verticalSpeedFpm, fuelFlowLbsPerHour }: RecordedVerticalStage) => ({
    speedKt,
    verticalSpeedFpm,
    fuelFlowLbsPerHour,
  });
  return {
    ...start,
    taxiFuelLbs: recorded.taxiFuelLbs ?? start.taxiFuelLbs,
    climb: recorded.climb ? stage(recorded.climb) : start.climb,
    cruise: recorded.cruise
      ? {
          speedKt: recorded.cruise.speedKt,
          fuelFlowLbsPerHour: recorded.cruise.fuelFlowLbsPerHour,
        }
      : start.cruise,
    descent: recorded.descent ? stage(recorded.descent) : start.descent,
  };
}

/**
 * Whether the flight that just ended is the one that gave its type fuel planning: the
 * type has no profile, and with this flight every stage of it is measured. `flights` is
 * the logbook with the flight in it.
 */
export function givesFuelPlanning(
  flights: readonly FlightSummary[],
  flight: FlightSummary,
  hasProfile: (icaoType: string) => boolean
): boolean {
  const icao = flight.aircraft.icao?.trim().toUpperCase();
  if (!icao || hasProfile(icao)) return false;
  return completesType(flights, flight.id);
}
