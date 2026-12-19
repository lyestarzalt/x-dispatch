import type { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { SCENE_PER_NIT } from './photometry';
import { daySky, extinctionFor, skyAt } from './skyLook';

const luma = (color: Color) => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
const at = (altitude: number, cover?: number) => skyAt({ altitude, bearing: 0 }, cover);

describe('skyAt', () => {
  it('points at the sun: ahead of the nose is -z, the right wing +x, up +y', () => {
    const ahead = skyAt({ altitude: 30, bearing: 0 }).sunDirection;
    expect(ahead[2]).toBeLessThan(0);
    expect(ahead[0]).toBeCloseTo(0);
    expect(ahead[1]).toBeCloseTo(0.5);
    expect(skyAt({ altitude: 30, bearing: 90 }).sunDirection[0]).toBeGreaterThan(0.8);
    expect(skyAt({ altitude: -10, bearing: 0 }).sunDirection[1]).toBeLessThan(0);
  });

  it('lights the ground at noon with the hundred thousand lux of a clear day', () => {
    const day = at(60, 0);
    const onGround = luma(day.sun) * Math.sin(Math.PI / 3) + luma(day.ambient);
    const lux = onGround / SCENE_PER_NIT;
    expect(lux).toBeGreaterThan(70_000);
    expect(lux).toBeLessThan(130_000);
    // The sky alone gives a clear day's ten to twenty-five thousand.
    expect(luma(day.ambient) / SCENE_PER_NIT).toBeGreaterThan(8_000);
    expect(luma(day.ambient) / SCENE_PER_NIT).toBeLessThan(30_000);
    // Sunlit concrete is brighter than the sky above the horizon.
    expect((0.27 * onGround) / Math.PI).toBeGreaterThan(luma(day.lowSky));
  });

  it('has no sunlight at night and the ground lit by a hundredth of a lux or so', () => {
    const night = at(-30);
    expect(night.sun.getHex()).toBe(0);
    expect(night.dark).toBeGreaterThan(0.9);
    expect(luma(night.ambient)).toBeGreaterThan(0);
    expect(luma(night.ambient) / SCENE_PER_NIT).toBeLessThan(0.1);
    expect(at(60, 0).dark).toBeCloseTo(0, 1);
  });

  it('darkens the ground steadily as the sun goes down', () => {
    const darks = [60, 20, 5, 0, -4, -8, -14].map((altitude) => at(altitude).dark);
    expect(darks).toEqual([...darks].sort((a, b) => a - b));
  });

  it('lights shade on a clear afternoon blue, and not as blue as the sky itself', () => {
    const { ambient } = skyAt({ altitude: 35, bearing: 180 }, 0);
    expect(ambient.b).toBeGreaterThan(ambient.r);
    expect(ambient.b / ambient.r).toBeLessThan(2.5);
  });

  it('turns the sunlight orange near the horizon', () => {
    const low = at(2, 0).sun;
    const high = at(60, 0).sun;
    expect(low.r / low.b).toBeGreaterThan((high.r / high.b) * 3);
  });

  it('takes the sun away under a full deck of cloud and greys the light', () => {
    const overcast = at(40, 1);
    const clear = at(40, 0);
    expect(overcast.sun.getHex()).toBe(0);
    expect(overcast.cover).toBe(1);
    // Cloud light is close to white; a clear sky's is blue.
    expect(overcast.ambient.b / overcast.ambient.r).toBeLessThan(clear.ambient.b / clear.ambient.r);
  });

  it('keeps one midday look for when nothing is known', () => {
    expect(daySky()).toBe(daySky());
    expect(daySky().sunDirection[1]).toBeGreaterThan(0.5);
  });
});

describe('extinctionFor', () => {
  it("leaves a twentieth of a mark's contrast at the distance called the visibility", () => {
    // WMO's meteorological optical range: 5% of the contrast is left at that distance.
    expect(Math.exp(-extinctionFor(400) * 400)).toBeCloseTo(0.05, 10);
    expect(extinctionFor(50_000)).toBeCloseTo(5.99e-5, 7);
  });

  it('is part of how the outdoors looks', () => {
    const sun = { altitude: 30, bearing: 90 };
    expect(skyAt(sun, 0, undefined, 400).extinction).toBe(extinctionFor(400));
    expect(skyAt(sun).extinction).toBe(extinctionFor(50_000));
    expect(daySky().extinction).toBe(extinctionFor(50_000));
  });
});

describe('skyAt with the drawn sky measured', () => {
  it('lights the ground with the measured sun and sky in place of the model', () => {
    const measured = { sun: [80, 70, 60], onGround: [10, 12, 16], lowSky: [3, 4, 5] } as const;
    const sky = skyAt({ altitude: 40, bearing: 180 }, 0, undefined, undefined, {
      sun: [...measured.sun],
      onGround: [...measured.onGround],
      lowSky: [...measured.lowSky],
    });
    expect(sky.sun.r).toBeCloseTo(80, 6);
    expect(sky.sun.b).toBeCloseTo(60, 6);
    // The sky's light, plus what the surroundings send back and the night's own.
    expect(sky.ambient.g).toBeGreaterThan(12);
    expect(sky.lowSky.g).toBeGreaterThanOrEqual(4);
    expect(sky.lowSky.g).toBeLessThan(4.01);
  });
});
