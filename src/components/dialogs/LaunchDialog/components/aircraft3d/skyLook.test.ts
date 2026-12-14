import { describe, expect, it } from 'vitest';
import { DAY_SKY, skyAt } from './skyLook';

describe('skyAt', () => {
  it('is full night with the sun well below the horizon, stars out', () => {
    const night = skyAt(-30);
    expect(night.stars).toBe(1);
    expect(night.light).toBeLessThan(0.05);
    expect(skyAt(-12)).toEqual(night);
  });

  it('is full day from 20 degrees up, no stars', () => {
    expect(skyAt(20)).toEqual(DAY_SKY);
    expect(skyAt(60).light).toBe(1);
    expect(skyAt(60).stars).toBe(0);
  });

  it('brightens steadily as the sun climbs', () => {
    const lights = [-12, -8, -4, 0, 3, 10, 20].map((altitude) => skyAt(altitude).light);
    expect(lights).toEqual([...lights].sort((a, b) => a - b));
  });

  it('warms the horizon at sunrise and sunset', () => {
    const { horizon } = skyAt(-1);
    expect(horizon.r).toBeGreaterThan(horizon.b);
    expect(DAY_SKY.horizon.b).toBeGreaterThan(DAY_SKY.horizon.r);
  });
});
