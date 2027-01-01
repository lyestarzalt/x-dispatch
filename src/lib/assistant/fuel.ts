/** The planner's fuel plan as an assistant reads it: pounds and minutes, rounded. */
import type { FuelPlan } from '@/lib/performance/fuelPlan';
import type { PlanWeights, WeightCheck } from '@/lib/performance/weights';

const lbs = (value: number) => Math.round(value);

const weight = (check: WeightCheck) => ({
  lbs: lbs(check.lbs),
  limit_lbs: check.limitLbs === null ? null : lbs(check.limitLbs),
  over_limit: check.over,
});

export interface FuelAnswerInput {
  aircraft: { icao: string; name: string };
  profileFrom: 'pilot' | 'built-in' | 'measured on flights';
  fuel: FuelPlan;
  wind: 'forecast' | 'still air';
  alternate: string | null;
  /** Null when Flight setup holds another aircraft type, so its payload is not this plan's. */
  weights: PlanWeights | null;
  /** The fill that puts the block fuel in the Flight setup aircraft; null for another type. */
  tanksPercent: number | null;
}

export function fuelAnswer(input: FuelAnswerInput) {
  const { fuel } = input;
  return {
    aircraft: input.aircraft.icao,
    aircraft_name: input.aircraft.name,
    performance_from: input.profileFrom,
    winds: input.wind,
    ...(fuel.averageTailwindKt !== null && {
      average_tailwind_kt: Math.round(fuel.averageTailwindKt),
    }),
    trip_minutes: Math.round(fuel.tripMinutes),
    fuel_lbs: {
      taxi: lbs(fuel.taxiFuelLbs),
      trip: lbs(fuel.tripFuelLbs),
      contingency: lbs(fuel.contingencyFuelLbs),
      ...(fuel.alternate && { alternate: lbs(fuel.alternate.fuelLbs) }),
      final_reserve: lbs(fuel.reserveFuelLbs),
      ...(fuel.extraFuelLbs > 0 && { extra: lbs(fuel.extraFuelLbs) }),
      block: lbs(fuel.blockFuelLbs),
    },
    alternate: input.alternate,
    more_than_the_tanks_hold: fuel.exceedsUsableFuel,
    ...(input.weights && {
      weights: {
        payload_lbs: lbs(input.weights.payloadLbs),
        zero_fuel: weight(input.weights.zeroFuel),
        takeoff: weight(input.weights.takeoff),
        landing: weight(input.weights.landing),
      },
    }),
    ...(input.tanksPercent !== null && { set_fuel_percent: input.tanksPercent }),
  };
}
