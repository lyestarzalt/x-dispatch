import type { Feet, FeetPerMinute, Knots, Pounds, PoundsPerHour } from '@/types/units';

export type FuelType = 'jet' | 'avgas';
/** The runway surface the aircraft accepts, as the `.lnmperf` format names it. */
export type RunwayType = 'SOFT' | 'HARD' | 'WATER' | 'WATERLAND';

export interface LevelStage {
  speedKt: Knots;
  fuelFlowLbsPerHour: PoundsPerHour;
}

export interface VerticalStage extends LevelStage {
  /** Magnitude of the climb or descent rate; the sign is implied by the stage. */
  verticalSpeedFpm: FeetPerMinute;
}

/**
 * One aircraft's planning figures: the model of the `.lnmperf` file, in pounds whatever
 * unit the file used. A fixed speed and fuel flow per stage, a fixed vertical rate for
 * climb and descent, and the fuel policy that turns trip fuel into block fuel.
 */
export interface AircraftPerformance {
  name: string;
  /** ICAO type designator, `B738`, `C172`. */
  aircraftType: string;
  description: string;
  fuelType: FuelType;
  /** The file stored fuel in US gallons; kept so the file is written back the same way. */
  fuelAsVolume: boolean;
  usableFuelLbs: Pounds;
  reserveFuelLbs: Pounds;
  taxiFuelLbs: Pounds;
  extraFuelLbs: Pounds;
  /** Contingency on the trip fuel, percent. */
  contingencyPercent: number;
  minRunwayLengthFt: Feet;
  runwayType: RunwayType;
  climb: VerticalStage;
  cruise: LevelStage;
  descent: VerticalStage;
  /** Zero speed or flow means the cruise figures apply to the alternate leg. */
  alternate: LevelStage;
}
