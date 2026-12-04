import { describe, expect, it } from 'vitest';
import { rampXPlaneIndices } from './rampIndex';

describe('rampXPlaneIndices', () => {
  it('numbers ramps by name, whatever their order in apt.dat', () => {
    const locations = [
      { name: 'Gate C1', latitude: 1 },
      { name: 'Gate A1', latitude: 2 },
      { name: 'Gate B1', latitude: 3 },
    ];
    expect(rampXPlaneIndices(locations)).toEqual([2, 0, 1]);
  });

  it('orders two ramps with one name by latitude', () => {
    const locations = [
      { name: 'Ramp', latitude: 50.2 },
      { name: 'Ramp', latitude: 50.1 },
    ];
    expect(rampXPlaneIndices(locations)).toEqual([1, 0]);
  });

  it('gives nothing for an airport with no ramps', () => {
    expect(rampXPlaneIndices([])).toEqual([]);
  });
});
