import { describe, expect, it } from 'vitest';
import type { MetarObservation } from '@/lib/weatherScan/parseMetarFeed';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { conditionsByAirport, searchWeather } from './weather';

const airport = (icao: string, lat: number, lon: number): Airport =>
  ({ icao, name: `${icao} Airport`, lat, lon }) as Airport;
const AIRPORTS = [
  airport('EGLL', 51.47, -0.45),
  airport('EGKK', 51.15, -0.19),
  airport('EHAM', 52.31, 4.76),
  airport('ENGM', 60.19, 11.1),
];

const report = (icao: string, patch: Partial<MetarObservation>): MetarObservation => ({
  icao,
  issued: '011250Z',
  ageMinutes: 12.4,
  raw: `${icao} 011250Z`,
  categories: [],
  visibilityMetres: 9999,
  visibilityLabel: null,
  ceilingFeet: null,
  phenomena: [],
  windLabel: null,
  gustKt: null,
  ...patch,
});
const REPORTS = [
  report('EGLL', { categories: ['fog', 'lowVisibility'], visibilityMetres: 300, ceilingFeet: 200 }),
  report('EGKK', { categories: ['lowVisibility'], visibilityMetres: 1500 }),
  report('EHAM', { categories: ['strongWind'], gustKt: 42 }),
  report('ENGM', { categories: ['snow'], visibilityMetres: 2500 }),
];

describe('searchWeather', () => {
  it('finds reports showing any of the conditions, worst visibility first', () => {
    const answer = searchWeather(REPORTS, AIRPORTS, { conditions: ['fog', 'snow'] });
    expect(answer.airports?.map((a) => a.icao)).toEqual(['EGLL', 'ENGM']);
    expect(answer.airports?.[0]).toMatchObject({
      name: 'EGLL Airport',
      visibility_m: 300,
      age_minutes: 12,
      metar: 'EGLL 011250Z',
    });
    expect(answer.reports_checked).toBe(4);
  });

  it('narrows by region, visibility, ceiling and gusts', () => {
    const codes = (filter: Parameters<typeof searchWeather>[2]) =>
      searchWeather(REPORTS, AIRPORTS, filter).airports?.map((a) => a.icao);
    expect(codes({ region: 'EG' })).toEqual(['EGLL', 'EGKK']);
    expect(codes({ max_visibility_m: 1000 })).toEqual(['EGLL']);
    expect(codes({ max_ceiling_ft: 500 })).toEqual(['EGLL']);
    expect(codes({ min_gust_kt: 35 })).toEqual(['EHAM']);
  });

  it('lists the reports around an airport nearest first, with the distance', () => {
    const answer = searchWeather(REPORTS, AIRPORTS, { near: 'egll', within_nm: 250 });
    expect(answer.airports?.map((a) => a.icao)).toEqual(['EGLL', 'EGKK', 'EHAM']);
    expect(answer.airports?.[1]?.distance_nm).toBeGreaterThan(15);
    expect(answer.airports?.[1]?.distance_nm).toBeLessThan(30);
  });

  it('counts what it does not list, and refuses an unknown airport', () => {
    expect(searchWeather(REPORTS, AIRPORTS, { limit: 1 })).toMatchObject({
      matching: 4,
      not_shown: 3,
    });
    expect(searchWeather(REPORTS, AIRPORTS, { near: 'ZZZZ' }).error).toContain('ZZZZ');
  });
});

describe('conditionsByAirport', () => {
  it('maps each airport to the conditions of its report', () => {
    expect(conditionsByAirport(REPORTS).get('ENGM')).toEqual(['snow']);
  });
});
