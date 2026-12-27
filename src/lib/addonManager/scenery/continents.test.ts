import { describe, expect, it } from 'vitest';
import {
  continentOf,
  countryKey,
  countryOptions,
  packContinents,
  packCountryKeys,
} from './continents';
import { testPack } from './packFixture';

describe('countryKey', () => {
  it('is the three-letter code, with or without the name after it', () => {
    expect(countryKey('FRA France')).toBe('FRA');
    expect(countryKey('USA')).toBe('USA');
  });

  it('is the code of an old spelling the airport data still carries', () => {
    expect(countryKey('Swaziland')).toBe('SWZ');
  });

  it('is the text itself when it names no known country', () => {
    expect(countryKey('Sanaa Intl')).toBe('Sanaa Intl');
  });
});

describe('continentOf', () => {
  it('places a country by its code', () => {
    expect(continentOf('FRA France')).toBe('europe');
    expect(continentOf('USA')).toBe('northAmerica');
    expect(continentOf('PNG Papua New Guinea')).toBe('oceania');
    expect(continentOf('BOL Bolivia')).toBe('southAmerica');
    expect(continentOf('ZAF South Africa')).toBe('africa');
    expect(continentOf('JPN Japan')).toBe('asia');
  });

  it('places a country written without a code', () => {
    expect(continentOf('Swaziland')).toBe('africa');
  });

  it('is null for text that names no known country', () => {
    expect(continentOf('Sanaa Intl')).toBeNull();
  });
});

describe('countryOptions', () => {
  it('merges the spellings of one country and shows the name', () => {
    expect(countryOptions(['USA', 'USA United States', 'FRA France'])).toEqual([
      { key: 'FRA', name: 'France', continent: 'europe' },
      { key: 'USA', name: 'United States', continent: 'northAmerica' },
    ]);
  });

  it('shows the name the airport filter uses, even for a bare code or a misspelling', () => {
    expect(countryOptions(['UKR', 'USA United Statesv'])).toEqual([
      { key: 'UKR', name: 'Ukraine', continent: 'europe' },
      { key: 'USA', name: 'United States', continent: 'northAmerica' },
    ]);
  });
});

describe('a pack', () => {
  it('lists its countries and continents once each', () => {
    const pack = testPack('Alps');
    pack.classification.airportCountries = ['CHE Switzerland', 'CHE', 'AUT Austria', 'USA'];
    expect(packCountryKeys(pack)).toEqual(['CHE', 'AUT', 'USA']);
    expect(packContinents(pack)).toEqual(['europe', 'northAmerica']);
  });
});

describe('a country given by name alone', () => {
  it('is filed under the code X-Plane uses for that name', () => {
    expect(countryKey('France')).toBe('FRA');
    expect(countryKey('portugal')).toBe('PRT');
    expect(continentOf('France')).toBe('europe');
    expect(countryKey('Sudan')).toBe('SDN');
    expect(countryKey('South Sudan')).toBe('SSD');
  });

  it('merges with the same country written with its code', () => {
    expect(countryOptions(['France', 'FRA France'])).toEqual([
      { key: 'FRA', name: 'France', continent: 'europe' },
    ]);
  });

  it('stays as written when no code is known for it', () => {
    expect(countryKey('Atlantis')).toBe('Atlantis');
    expect(continentOf('Atlantis')).toBeNull();
  });
});
