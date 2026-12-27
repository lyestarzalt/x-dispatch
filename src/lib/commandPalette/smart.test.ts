import { describe, expect, it } from 'vitest';
import { positionFromText, routeFromText } from './smart';

const known = new Set(['EDDM', 'EDDH', 'KJFK', '3S8']);
const isAirport = (icao: string) => known.has(icao);

describe('routeFromText', () => {
  it('reads two airport codes in any case, with a space, a dash or an arrow', () => {
    expect(routeFromText('eddm eddh', isAirport)).toEqual({ from: 'EDDM', to: 'EDDH' });
    expect(routeFromText('EDDM-EDDH', isAirport)).toEqual({ from: 'EDDM', to: 'EDDH' });
    expect(routeFromText(' KJFK > 3S8 ', isAirport)).toEqual({ from: 'KJFK', to: '3S8' });
  });

  it('is not a route with one code, three, the same twice or an unknown one', () => {
    expect(routeFromText('EDDM', isAirport)).toBeNull();
    expect(routeFromText('EDDM EDDH KJFK', isAirport)).toBeNull();
    expect(routeFromText('EDDM EDDM', isAirport)).toBeNull();
    expect(routeFromText('EDDM ZZZZ', isAirport)).toBeNull();
    expect(routeFromText('', isAirport)).toBeNull();
  });
});

describe('positionFromText', () => {
  it('reads decimal degrees split by a space, a comma or a slash', () => {
    expect(positionFromText('48.35 11.78')).toEqual({ latitude: 48.35, longitude: 11.78 });
    expect(positionFromText('48.35, -11.78')).toEqual({ latitude: 48.35, longitude: -11.78 });
    expect(positionFromText('-33.94/151.17')).toEqual({ latitude: -33.94, longitude: 151.17 });
  });

  it('reads a flight plan coordinate', () => {
    const position = positionFromText('4821n01147e');
    expect(position?.latitude).toBeCloseTo(48.35, 2);
    expect(position?.longitude).toBeCloseTo(11.783, 2);
  });

  it('leaves words, whole numbers and impossible places alone', () => {
    expect(positionFromText('units')).toBeNull();
    expect(positionFromText('48 11')).toBeNull();
    expect(positionFromText('98.5 11.2')).toBeNull();
    expect(positionFromText('48.5 191.2')).toBeNull();
    expect(positionFromText('')).toBeNull();
  });
});
