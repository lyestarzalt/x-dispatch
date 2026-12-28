import { describe, expect, it } from 'vitest';
import { aircraftToModel, gearIsDown, nearestAircraft } from './trafficAircraft';

describe('gearIsDown', () => {
  it('is down on the ground and on a slow approach, up at speed', () => {
    expect(gearIsDown({ onGround: true, groundspeedKts: 0 })).toBe(true);
    expect(gearIsDown({ onGround: false, groundspeedKts: 140 })).toBe(true);
    expect(gearIsDown({ onGround: false, groundspeedKts: 250 })).toBe(false);
  });
});

describe('nearestAircraft', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });

  it('keeps them all when they fit', () => {
    expect(nearestAircraft([at(1, 1), at(2, 2)], at(0, 0), 5)).toHaveLength(2);
  });

  it('keeps the closest, a degree of longitude counting for less away from the equator', () => {
    const picked = nearestAircraft([at(60.3, 10), at(60, 10.5), at(61, 10)], at(60, 10), 1);
    expect(picked).toEqual([at(60, 10.5)]);
  });
});

describe('aircraftToModel', () => {
  // Heathrow, one aircraft on its apron, one 8 NM out on final, one over Paris.
  const egll = { latitude: 51.4706, longitude: -0.4619 };
  const parked = { id: 1, latitude: 51.471, longitude: -0.45 };
  const onFinal = { id: 2, latitude: 51.4775, longitude: -0.25 };
  const overParis = { id: 3, latitude: 48.86, longitude: 2.35 };
  const all = [parked, onFinal, overParis];

  it('takes the aircraft at the open airport and close by', () => {
    expect(aircraftToModel(all, egll, [])).toEqual([parked, onFinal]);
  });

  it('adds the selected aircraft wherever it is', () => {
    expect(aircraftToModel(all, egll, [3, null])).toEqual([parked, onFinal, overParis]);
    expect(aircraftToModel(all, null, [3])).toEqual([overParis]);
  });

  it('takes none with no airport open and nothing selected', () => {
    expect(aircraftToModel(all, null, [null])).toEqual([]);
  });
});
