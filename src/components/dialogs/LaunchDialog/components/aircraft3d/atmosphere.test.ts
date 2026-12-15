import { describe, expect, it } from 'vitest';
import {
  SKY_VIEW,
  airPhase,
  directionAt,
  hazePhase,
  rowAltitude,
  scattered,
  skyView,
  sunlight,
} from './atmosphere';

const luma = ([r, g, b]: number[]) => 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);

describe('sunlight', () => {
  it('is nearly white overhead and loses a little blue', () => {
    const [r, , b] = sunlight(90);
    expect(r).toBeGreaterThan(0.85);
    expect(b).toBeGreaterThan(0.6);
    expect(r).toBeGreaterThan(b);
  });

  it('reddens and dims as the sun gets low', () => {
    const high = sunlight(60);
    const low = sunlight(3);
    expect(luma(low)).toBeLessThan(luma(high) * 0.6);
    expect(low[0] / low[2]).toBeGreaterThan((high[0] / high[2]) * 2);
  });

  it('goes out as the disc sets', () => {
    expect(luma(sunlight(0))).toBeLessThan(luma(sunlight(1)));
    expect(sunlight(-0.3)).toEqual([0, 0, 0]);
    expect(sunlight(-20)).toEqual([0, 0, 0]);
  });
});

describe('scattered', () => {
  const lit = (view: [number, number, number], sun: [number, number, number]) => {
    const { air, haze, again } = scattered(view, sun);
    const cosine = view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2];
    return air.map(
      (value, c) => value * airPhase(cosine) + (haze[c] ?? 0) * hazePhase(cosine) + (again[c] ?? 0)
    );
  };

  it('makes the midday sky blue overhead and paler at the horizon', () => {
    const sun = directionAt(60, 0);
    const [r, , b] = lit(directionAt(90, 0), sun);
    expect(b).toBeGreaterThan((r ?? 0) * 2);
    const horizon = lit(directionAt(2, 180), sun);
    expect(luma(horizon)).toBeGreaterThan(luma(lit(directionAt(90, 0), sun)));
    expect((horizon[2] ?? 0) / (horizon[0] ?? 1)).toBeLessThan((b ?? 0) / (r ?? 1));
  });

  it('makes the horizon under a setting sun warmer than the sky opposite', () => {
    const sun = directionAt(1, 0);
    const towards = lit(directionAt(3, 10), sun);
    const away = lit(directionAt(3, 180), sun);
    expect((towards[0] ?? 0) / (towards[2] ?? 1)).toBeGreaterThan(
      ((away[0] ?? 0) / (away[2] ?? 1)) * 1.5
    );
  });

  it('keeps a glow in the sky after sunset and none at night', () => {
    const dusk = luma(lit(directionAt(10, 0), directionAt(-4, 0)));
    const day = luma(lit(directionAt(10, 0), directionAt(30, 0)));
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(day * 0.1);
    expect(luma(lit(directionAt(10, 0), directionAt(-25, 0)))).toBeLessThan(dusk * 1e-6);
  });
});

describe('skyView', () => {
  it('fills a table that crowds its rows towards the horizon', () => {
    const { air, haze } = skyView(40);
    for (const cells of [air, haze]) {
      expect(cells).toHaveLength(SKY_VIEW.width * SKY_VIEW.height * 4);
      expect(cells.every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
    }
    expect(rowAltitude(0)).toBeLessThan(1);
    expect(rowAltitude(SKY_VIEW.height - 1)).toBeGreaterThan(80);
  });

  it('lights level ground with a blue cast, a fraction of the sun itself', () => {
    const { onGround } = skyView(60);
    expect(onGround[2]).toBeGreaterThan(onGround[0]);
    // A clear sky gives about a tenth to a fifth of what the sun does.
    const share = luma(onGround) / (luma(sunlight(60)) * Math.sin(Math.PI / 3));
    expect(share).toBeGreaterThan(0.05);
    expect(share).toBeLessThan(0.3);
  });

  it('is worked out in a few milliseconds', () => {
    skyView(20);
    const started = performance.now();
    for (let i = 0; i < 5; i++) skyView(5 + i);
    expect((performance.now() - started) / 5).toBeLessThan(40);
  });

  it('dims the ground as the sun goes down', () => {
    const lights = [40, 10, 2, -3, -8].map((altitude) => luma(skyView(altitude).onGround));
    expect(lights).toEqual([...lights].sort((a, b) => b - a));
  });
});
