import { describe, expect, it } from 'vitest';
import type { Feet, NauticalMiles, TrueDegrees } from '@/types/units';
import {
  MAX_WIND_POINTS,
  WIND_LEVELS_HPA,
  parseWindsAloft,
  pressureAltitudeFt,
  tailwindComponent,
  tailwindFromSamples,
  windAt,
  windSamplePoints,
  windsAloftUrl,
} from './windsAloft';

/** An Open-Meteo reply for one point: every level the same wind, at the two hours given. */
function reply(lat: number, lon: number, speedKt: number, fromDeg: number) {
  const hourly: Record<string, unknown> = { time: ['2026-12-09T10:00', '2026-12-09T11:00'] };
  for (const p of WIND_LEVELS_HPA) {
    hourly[`wind_speed_${p}hPa`] = [0, speedKt];
    hourly[`wind_direction_${p}hPa`] = [0, fromDeg];
  }
  return { latitude: lat, longitude: lon, hourly };
}

describe('pressureAltitudeFt', () => {
  it('puts the levels at their standard-atmosphere altitudes', () => {
    expect(pressureAltitudeFt(1013.25)).toBeCloseTo(0, 6);
    expect(pressureAltitudeFt(500)).toBeCloseTo(18281, 0);
    expect(pressureAltitudeFt(250)).toBeCloseTo(33999, -2);
  });
});

describe('windsAloftUrl', () => {
  it('asks for every level in knots, hours in UTC, points rounded', () => {
    const url = new URL(
      windsAloftUrl([
        { latitude: 51.4706, longitude: -0.4619 },
        { latitude: 49.0097, longitude: 2.5479 },
      ])
    );
    expect(url.host).toBe('api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('51.47,49.01');
    expect(url.searchParams.get('longitude')).toBe('-0.46,2.55');
    expect(url.searchParams.get('wind_speed_unit')).toBe('kn');
    expect(url.searchParams.get('hourly')).toContain('wind_direction_250hPa');
  });
});

describe('parseWindsAloft', () => {
  it('takes the hour nearest now and turns the wind into components', () => {
    const samples = parseWindsAloft(
      JSON.stringify([reply(51, 0, 100, 270)]),
      new Date('2026-12-09T10:50:00Z')
    )!;
    // From the west: blows towards the east.
    expect(samples[0]!.u[0]).toBeCloseTo(100, 6);
    expect(samples[0]!.v[0]).toBeCloseTo(0, 6);
  });

  it('reads a single point reply, which is not an array', () => {
    const at = new Date('2026-12-09T10:00:00Z');
    expect(parseWindsAloft(JSON.stringify(reply(51, 0, 10, 0)), at)).toHaveLength(1);
  });

  it('takes each point at its own time', () => {
    const samples = parseWindsAloft(
      JSON.stringify([reply(51, 0, 100, 270), reply(51, 5, 100, 270)]),
      [new Date('2026-12-09T10:10:00Z'), new Date('2026-12-09T11:20:00Z')]
    )!;
    // The reply holds no wind at 10:00 and 100 kt at 11:00.
    expect(samples[0]!.u[0]).toBeCloseTo(0, 6);
    expect(samples[1]!.u[0]).toBeCloseTo(100, 6);
  });

  it('has no winds for a time the forecast does not reach', () => {
    const body = JSON.stringify([reply(51, 0, 100, 270)]);
    expect(parseWindsAloft(body, new Date('2026-12-09T13:59:00Z'))).toHaveLength(1);
    expect(parseWindsAloft(body, new Date('2026-12-09T14:01:00Z'))).toBeNull();
    expect(parseWindsAloft(body, new Date('2026-12-11T10:00:00Z'))).toBeNull();
  });

  it('refuses a reply that is not a forecast', () => {
    expect(parseWindsAloft('nope', new Date())).toBeNull();
    expect(parseWindsAloft(JSON.stringify({ error: true, reason: 'x' }), new Date())).toBeNull();
  });
});

describe('windAt and the tailwind', () => {
  const now = new Date('2026-12-09T11:00:00Z');

  it('uses the nearest point and gives a tailwind on the downwind track only', () => {
    const samples = parseWindsAloft(
      JSON.stringify([reply(0, 0, 80, 270), reply(0, 20, 40, 90)]),
      now
    )!;
    const wind = windAt(samples, { latitude: 0, longitude: 1 }, 30000 as Feet)!;
    expect(tailwindComponent(wind, 90 as TrueDegrees)).toBeCloseTo(80, 6);
    expect(tailwindComponent(wind, 270 as TrueDegrees)).toBeCloseTo(-80, 6);
    expect(tailwindComponent(wind, 0 as TrueDegrees)).toBeCloseTo(0, 6);
  });

  it('blends the levels around the altitude', () => {
    const r = reply(0, 0, 0, 270);
    const speeds = WIND_LEVELS_HPA.map((p) => (p === 300 ? 60 : p === 250 ? 100 : 0));
    WIND_LEVELS_HPA.forEach((p, i) => {
      r.hourly[`wind_speed_${p}hPa`] = [0, speeds[i]];
    });
    const samples = parseWindsAloft(JSON.stringify([r]), now)!;
    const mid = (pressureAltitudeFt(300) + pressureAltitudeFt(250)) / 2;
    expect(windAt(samples, { latitude: 0, longitude: 0 }, mid as Feet)!.u).toBeCloseTo(80, 6);
  });

  it('gives each leg the wind along its track', () => {
    const samples = parseWindsAloft(JSON.stringify([reply(0, 0, 50, 270)]), now)!;
    const tailwind = tailwindFromSamples(samples);
    const east = tailwind(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 1 },
      35000 as Feet
    );
    expect(east).toBeCloseTo(50, 3);
  });
});

describe('windSamplePoints', () => {
  it('spaces points along the route, ends included, capped', () => {
    const route = [
      { latitude: 0, longitude: 0, distanceNm: 0 as NauticalMiles },
      { latitude: 0, longitude: 10, distanceNm: 600 as NauticalMiles },
    ];
    const pts = windSamplePoints(route);
    expect(pts).toHaveLength(7);
    expect(pts[0]).toEqual({ latitude: 0, longitude: 0 });
    expect(pts[6]).toEqual({ latitude: 0, longitude: 10 });
    expect(pts[3]!.longitude).toBeCloseTo(5, 6);
    const far = [route[0]!, { latitude: 0, longitude: 100, distanceNm: 6000 as NauticalMiles }];
    expect(windSamplePoints(far)).toHaveLength(MAX_WIND_POINTS);
  });

  it('crosses the antimeridian the short way', () => {
    const route = [
      { latitude: 0, longitude: 179, distanceNm: 0 as NauticalMiles },
      { latitude: 0, longitude: -179, distanceNm: 120 as NauticalMiles },
    ];
    const mid = windSamplePoints(route, 60 as NauticalMiles)[1]!;
    expect(Math.abs(mid.longitude)).toBeCloseTo(180, 6);
  });
});
