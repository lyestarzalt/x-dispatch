import { describe, expect, it } from 'vitest';
import {
  SURFACE_TEXTURE_NAMES,
  pavementName,
  runwayTextureName,
  surfaceKind,
  surfaceRank,
  surfaceTextureName,
} from './surface';

describe('surfaceKind', () => {
  it('reads the older codes', () => {
    expect(surfaceKind(1)).toBe('asphalt');
    expect(surfaceKind(2)).toBe('concrete');
    expect(surfaceKind(3)).toBe('grass');
    expect(surfaceKind(12)).toBe('lakebed');
    expect(surfaceKind(13)).toBe('water');
    expect(surfaceKind(15)).toBe('transparent');
  });

  it('reads every X-Plane 12 shade as asphalt or concrete', () => {
    // Tokyo Haneda (RJTT) in Global Airports: all four runways and 83 pavements are code 35.
    expect(surfaceKind(35)).toBe('asphalt');
    for (let code = 20; code <= 38; code++) expect(surfaceKind(code)).toBe('asphalt');
    for (let code = 50; code <= 57; code++) expect(surfaceKind(code)).toBe('concrete');
  });

  it('knows no code outside the specification', () => {
    for (const code of [0, 6, 11, 19, 39, 49, 58, NaN]) expect(surfaceKind(code)).toBeNull();
  });
});

describe('pavementName', () => {
  it('names the shade and look of each hard surface', () => {
    expect(pavementName(1)).toBe('asphalt_2b');
    expect(pavementName(20)).toBe('asphalt_1b');
    expect(pavementName(22)).toBe('asphalt_1a');
    expect(pavementName(26)).toBe('asphalt_2c');
    expect(pavementName(35)).toBe('asphalt_5b');
    expect(pavementName(38)).toBe('asphalt_5c');
    expect(pavementName(2)).toBe('concrete_2a');
    expect(pavementName(50)).toBe('concrete_1a');
    expect(pavementName(54)).toBe('concrete_2b');
    expect(pavementName(57)).toBe('concrete_3b');
  });

  it('has none for soft surfaces', () => {
    expect(pavementName(3)).toBeNull();
    expect(pavementName(15)).toBeNull();
  });
});

describe('surfaceRank', () => {
  it('puts any asphalt ahead of grass, whatever its code', () => {
    expect(surfaceRank(35)).toBeLessThan(surfaceRank(3));
    expect(surfaceRank(55)).toBeLessThan(surfaceRank(5));
    expect(surfaceRank(1)).toBeLessThan(surfaceRank(2));
    expect(surfaceRank(3)).toBeLessThan(surfaceRank(99));
  });
});

describe('runwayTextureName', () => {
  it('gives a runway its own picture only where X-Plane has one', () => {
    // rwy_concrete_3a.pol names concrete_3a_rwy_ALB; every other rwy_ file names the twy_ picture.
    expect(runwayTextureName(55)).toBe('concrete_3a_rwy');
    expect(runwayTextureName(35)).toBe('asphalt_5b');
    expect(runwayTextureName(3)).toBe('grass');
    expect(runwayTextureName(13)).toBeNull();
    expect(SURFACE_TEXTURE_NAMES).toContain('concrete_3a_rwy');
  });
});

describe('surfaceTextureName', () => {
  it('names a texture for hard and soft ground, none for water or the transparent surface', () => {
    expect(surfaceTextureName(35)).toBe('asphalt_5b');
    expect(surfaceTextureName(3)).toBe('grass');
    expect(surfaceTextureName(14)).toBe('snow');
    expect(surfaceTextureName(13)).toBeNull();
    expect(surfaceTextureName(15)).toBeNull();
    expect(surfaceTextureName(99)).toBeNull();
  });

  it('lists every texture once: 20 asphalts, 9 concretes and 5 soft surfaces', () => {
    expect(new Set(SURFACE_TEXTURE_NAMES).size).toBe(SURFACE_TEXTURE_NAMES.length);
    expect(SURFACE_TEXTURE_NAMES).toHaveLength(35);
    expect(SURFACE_TEXTURE_NAMES).toContain('asphalt_1d');
    expect(SURFACE_TEXTURE_NAMES).toContain('lakebed');
  });
});
