import { describe, expect, it } from 'vitest';
import { createAirportHistory } from './airportHistory';

describe('createAirportHistory', () => {
  it('goes back and forward through the airports opened', () => {
    const history = createAirportHistory();
    for (const icao of ['EDDM', 'EDDH', 'LFPG']) history.visit(icao);
    expect(history.back()).toBe('EDDH');
    expect(history.back()).toBe('EDDM');
    expect(history.back()).toBeNull();
    expect(history.forward()).toBe('EDDH');
    expect(history.forward()).toBe('LFPG');
    expect(history.forward()).toBeNull();
  });

  it('keeps its place when the airport it went back to is reported as opened', () => {
    const history = createAirportHistory();
    for (const icao of ['EDDM', 'EDDH']) history.visit(icao);
    expect(history.back()).toBe('EDDM');
    history.visit('EDDM');
    expect(history.forward()).toBe('EDDH');
  });

  it('drops what lay ahead once another airport is opened after going back', () => {
    const history = createAirportHistory();
    for (const icao of ['EDDM', 'EDDH', 'LFPG']) history.visit(icao);
    history.back();
    history.visit('KJFK');
    expect(history.forward()).toBeNull();
    expect(history.back()).toBe('EDDH');
  });

  it('forgets the oldest airports past its limit', () => {
    const history = createAirportHistory(2);
    for (const icao of ['EDDM', 'EDDH', 'LFPG']) history.visit(icao);
    expect(history.back()).toBe('EDDH');
    expect(history.back()).toBeNull();
  });
});
