import { describe, expect, it } from 'vitest';
import type { Pounds } from '@/types/units';
import type { FuelPlan } from './fuelPlan';
import { planWeights, tankPercentagesForFuel, weightLimitsFor } from './weights';

const FUEL = {
  blockFuelLbs: 12000,
  taxiFuelLbs: 400,
  tripFuelLbs: 8000,
} as unknown as FuelPlan;

describe('weightLimitsFor', () => {
  it('takes the installed aircraft first, then the type', () => {
    const type = {
      emptyLbs: 90000 as Pounds,
      maxTakeoffLbs: 174000 as Pounds,
      maxLandingLbs: 146000 as Pounds,
      maxZeroFuelLbs: null,
    };
    expect(weightLimitsFor({ emptyWeight: 91300, maxWeight: 174200 } as never, type)).toEqual({
      emptyLbs: 91300,
      maxTakeoffLbs: 174200,
      maxLandingLbs: 146000,
      maxZeroFuelLbs: null,
    });
    expect(weightLimitsFor({ emptyWeight: 0, maxWeight: 0 } as never, type).emptyLbs).toBe(90000);
    expect(weightLimitsFor(null, null).emptyLbs).toBeNull();
  });
});

describe('planWeights', () => {
  const limits = {
    emptyLbs: 90000 as Pounds,
    maxTakeoffLbs: 120000 as Pounds,
    maxLandingLbs: 105000 as Pounds,
    maxZeroFuelLbs: null,
  };

  it('adds payload, then the fuel taken off, then takes the trip away', () => {
    const w = planWeights(limits, 20000 as Pounds, FUEL)!;
    expect(w.zeroFuel).toEqual({ lbs: 110000, limitLbs: null, over: false });
    expect(w.takeoff.lbs).toBe(121600);
    expect(w.takeoff.over).toBe(true);
    expect(w.landing).toEqual({ lbs: 113600, limitLbs: 105000, over: true });
  });

  it('gives nothing without an empty weight', () => {
    expect(planWeights({ ...limits, emptyLbs: null }, 0 as Pounds, FUEL)).toBeNull();
  });
});

describe('tankPercentagesForFuel', () => {
  it('fills every tank to the same share, capped at full', () => {
    const ac = { maxFuel: 1000, tankRatios: [0.4, 0.4, 0.2] };
    expect(tankPercentagesForFuel(ac, 333 as Pounds)).toEqual([33.3, 33.3, 33.3]);
    expect(tankPercentagesForFuel(ac, 5000 as Pounds)).toEqual([100, 100, 100]);
    expect(tankPercentagesForFuel({ maxFuel: 0, tankRatios: [1] }, 10 as Pounds)).toEqual([0]);
  });
});
