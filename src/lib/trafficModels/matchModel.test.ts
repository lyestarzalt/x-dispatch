import { describe, expect, it } from 'vitest';
import {
  MODEL_FAMILIES,
  airlineOfCallsign,
  indexModels,
  lookAlikes,
  matchModel,
} from './matchModel';

const index = indexModels([
  { id: 'A320_BAW', matches: [{ type: 'A320', airline: 'BAW' }] },
  { id: 'A320_AFR', matches: [{ type: 'A320', airline: 'AFR' }] },
  { id: 'B738', matches: [{ type: 'B738', airline: null }] },
  { id: 'B738_RYR', matches: [{ type: 'B738', airline: 'RYR' }] },
]);

describe('airlineOfCallsign', () => {
  it('takes the three letters before a flight number', () => {
    expect(airlineOfCallsign('BAW123')).toBe('BAW');
    expect(airlineOfCallsign('afr12ab')).toBe('AFR');
  });

  it('gives none for a registration or a short callsign', () => {
    expect(airlineOfCallsign('GABCD')).toBeNull();
    expect(airlineOfCallsign('N123AB')).toBeNull();
    expect(airlineOfCallsign('DLHA')).toBeNull();
  });
});

describe('matchModel', () => {
  it('gives the airline its own paint', () => {
    expect(matchModel(index, 'A320', 'AFR')).toEqual({ id: 'A320_AFR', painted: true });
  });

  it('gives the shape unpainted when the airline has no paint on the type', () => {
    expect(matchModel(index, 'A320', 'DLH')).toEqual({ id: 'A320_BAW', painted: false });
    expect(matchModel(index, 'B738', null)).toEqual({ id: 'B738', painted: false });
  });

  it('gives a type the packages lack the closest look-alike they have', () => {
    // No B739 here: a B39M takes the B738, two places away, in the airline's paint.
    expect(matchModel(index, 'B39M', 'RYR')).toEqual({ id: 'B738_RYR', painted: true });
    expect(matchModel(index, 'A318', 'AFR')).toEqual({ id: 'A320_AFR', painted: true });
  });

  it('gives a newer type the older member of its family', () => {
    expect(matchModel(index, 'A20N', 'BAW')).toEqual({ id: 'A320_BAW', painted: true });
    expect(matchModel(index, 'B38M', 'UAL')).toEqual({ id: 'B738', painted: false });
  });

  it('gives nothing for a type the packages do not have', () => {
    expect(matchModel(index, 'C172', null)).toBeNull();
  });
});

describe('lookAlikes', () => {
  it('lists the rest of a family, the closest first', () => {
    expect(lookAlikes('B789')).toEqual(['B788', 'B78X']);
    expect(lookAlikes('A20N').slice(0, 2)).toEqual(['A320', 'A321']);
    expect(lookAlikes('ZZZZ')).toEqual([]);
  });

  it('has every type in one family only', () => {
    const all = MODEL_FAMILIES.flat();
    expect(new Set(all).size).toBe(all.length);
  });
});
