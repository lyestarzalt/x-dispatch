import { describe, expect, it } from 'vitest';
import type { Aircraft } from '@/types/aircraft';
import { loadedBalance, tankCapacities } from './balance';

// Laminar's Cessna 172 SP (X-Plane 12), as its .acf states it.
const C172: Pick<Aircraft, 'emptyWeight' | 'maxWeight' | 'maxFuel' | 'tankRatios' | 'balance'> = {
  emptyWeight: 1721,
  maxWeight: 2558,
  maxFuel: 350,
  tankRatios: [0.5, 0.5],
  balance: {
    emptyCg: [0, 0.3, 2.9],
    cgForward: 2.9,
    cgAft: 3.9,
    stations: [
      { at: [-0.853, 0.3, 3.346456528], kind: 'person' },
      { at: [0.853, 0.3, 3.346456528], kind: 'person' },
      { at: [-0.853, 0.2, 6.397637844], kind: 'person' },
      { at: [0.853, 0.2, 6.397637844], kind: 'person' },
      { at: [0, -0.2, 8.2020998], kind: 'cargo' },
      { at: [0, -0.23, 10.23622036], kind: 'cargo' },
    ],
    tanks: [
      [-4, 2.2, 4],
      [4, 2.2, 4],
    ],
  },
};

describe('tankCapacities', () => {
  it('shares the total fuel out by each tank’s ratio', () => {
    expect(tankCapacities(C172)).toEqual([175, 175]);
  });
});

describe('loadedBalance', () => {
  it('sums each weight at its arm from the empty aircraft', () => {
    // Two up front, one behind the pilot, bags, half fuel.
    const balance = loadedBalance(C172, [180, 160, 140, 0, 60, 0], [50, 50]);
    expect(balance?.weight).toBeCloseTo(2436);
    // (1721 × 2.9 + 340 × 3.3465 + 140 × 6.3976 + 60 × 8.2021 + 175 × 4) / 2436
    expect(balance?.cg).toBeCloseTo(3.37294, 4);
    expect(balance?.shareOfRange).toBeCloseTo(0.4729, 3);
    expect(balance?.withinLimits).toBe(true);
    expect(balance?.overweight).toBe(false);
  });

  it('sits on the forward limit when empty, as the file puts it', () => {
    const balance = loadedBalance(C172, [], []);
    expect(balance?.cg).toBeCloseTo(2.9);
    expect(balance?.shareOfRange).toBeCloseTo(0);
    expect(balance?.withinLimits).toBe(true);
  });

  it('goes out of limits aft with the back seats and baggage full and nobody up front', () => {
    const balance = loadedBalance(C172, [0, 0, 180, 180, 120, 50], [0, 0]);
    expect(balance?.cg).toBeGreaterThan(3.9);
    expect(balance?.shareOfRange).toBeGreaterThan(1);
    expect(balance?.withinLimits).toBe(false);
  });

  it('flags a weight over the maximum', () => {
    const balance = loadedBalance(C172, [220, 220, 180, 180, 120, 50], [100, 100]);
    expect(balance?.overweight).toBe(true);
  });

  it('has nothing to say for an aircraft without limits', () => {
    expect(loadedBalance({ ...C172, balance: undefined }, [], [])).toBeNull();
  });
});
