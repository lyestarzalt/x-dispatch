import { describe, expect, it } from 'vitest';
import { buildingTiles } from './loadAirportBuildings';

describe('buildingTiles', () => {
  it('is the airport tile alone away from an edge', () => {
    expect(buildingTiles(43.44, 5.22)).toEqual(['+43+005']);
  });

  it('adds the neighbours an airport on an edge reaches', () => {
    expect(buildingTiles(43.99, 5.98).sort()).toEqual(['+43+005', '+43+006', '+44+005', '+44+006']);
  });
});
