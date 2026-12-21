/**
 * The aircraft's balance as loaded: its weight and where its centre of gravity falls between
 * the limits its file sets, from the empty aircraft and each payload station's and tank's load
 * at the place the file gives it. The same figures X-Plane loads the aircraft from.
 */
import type { Aircraft } from '@/types/aircraft';
import type { Feet, Pounds } from '@/types/units';

export interface LoadedBalance {
  weight: Pounds;
  /** The centre of gravity, aft of the aircraft's reference point. */
  cg: Feet;
  /** Where it falls from the forward limit (0) to the aft limit (1); outside [0, 1] beyond them. */
  shareOfRange: number;
  withinLimits: boolean;
  overweight: boolean;
}

/** What each tank holds full: its share of the aircraft's total fuel. */
export function tankCapacities(aircraft: Pick<Aircraft, 'tankRatios' | 'maxFuel'>): Pounds[] {
  return (aircraft.tankRatios ?? []).map((ratio) => ratio * aircraft.maxFuel);
}

/**
 * @param payload each station's load, in the order of `payloadStations`
 * @param tankPercent each tank's fill, 0 to 100, in the order of `tankNames`
 * @returns null for an aircraft whose file sets no limits
 */
export function loadedBalance(
  aircraft: Pick<Aircraft, 'emptyWeight' | 'maxWeight' | 'maxFuel' | 'tankRatios' | 'balance'>,
  payload: Pounds[],
  tankPercent: number[]
): LoadedBalance | null {
  const { balance } = aircraft;
  if (!balance) return null;
  let weight = aircraft.emptyWeight;
  let moment = aircraft.emptyWeight * balance.emptyCg[2];
  balance.stations.forEach((station, i) => {
    const load = payload[i] ?? 0;
    weight += load;
    moment += load * station.at[2];
  });
  const capacities = tankCapacities(aircraft);
  balance.tanks.forEach((tank, i) => {
    const fuel = ((capacities[i] ?? 0) * (tankPercent[i] ?? 0)) / 100;
    weight += fuel;
    moment += fuel * tank[2];
  });
  const cg = weight > 0 ? moment / weight : balance.emptyCg[2];
  return {
    weight,
    cg,
    shareOfRange: (cg - balance.cgForward) / (balance.cgAft - balance.cgForward),
    withinLimits: cg >= balance.cgForward && cg <= balance.cgAft,
    overweight: aircraft.maxWeight > 0 && weight > aircraft.maxWeight,
  };
}
