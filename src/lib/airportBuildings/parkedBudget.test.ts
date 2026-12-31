import { describe, expect, it } from 'vitest';
import { nearestWithinBudget } from './parkedBudget';

const camera = { x: 0, y: 0, z: 0 };

describe('nearestWithinBudget', () => {
  it('leaves out a place beyond reach', () => {
    const carts = { places: [10, 0, 0, 0, 900, 0, 0, 0], trianglesEach: 100, reachM: 500 };
    expect(nearestWithinBudget([carts], camera, 1000)).toEqual([[0]]);
  });

  it('takes the nearest first across models until the budget is spent', () => {
    const carts = { places: [30, 0, 0, 0, 10, 0, 0, 0], trianglesEach: 100, reachM: 500 };
    const trucks = { places: [20, 0, 0, 0, 40, 0, 0, 0], trianglesEach: 300, reachM: 500 };
    // 10 m cart (100), 20 m truck (300), 30 m cart (100); the 40 m truck would pass 500.
    expect(nearestWithinBudget([carts, trucks], camera, 500)).toEqual([[1, 0], [0]]);
  });

  it('draws nothing when the nearest alone passes the budget', () => {
    const truck = { places: [5, 0, 0, 0], trianglesEach: 30_000, reachM: 500 };
    expect(nearestWithinBudget([truck], camera, 10_000)).toEqual([[]]);
  });
});
