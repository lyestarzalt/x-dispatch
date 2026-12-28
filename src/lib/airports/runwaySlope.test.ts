import { describe, expect, it } from 'vitest';
import { parseCifpRunways } from '@/lib/parsers/nav/cifpRunways';
import { formatSlopePercent, runwaySlope } from './runwaySlope';

const ends = (...lines: string[]) => parseCifpRunways(lines.join('\n'));

describe('runwaySlope', () => {
  it('works the slope out from the two threshold elevations', () => {
    // Paris CDG 08L/26R: 338 ft down to 318 ft over 4,215 m.
    const [west, east] = ends(
      'RWY:RW08L,     ,      ,00338, ,GLE ,3,   ;N48594447,E002330988,0000;',
      'RWY:RW26R,     ,      ,00318, ,GAU ,3,   ;N48595395,E002360724,1725;'
    );
    const down = runwaySlope(west, east);
    expect(down?.published).toBe(false);
    expect(down?.percent).toBeCloseTo(-0.165, 2);
    expect(runwaySlope(east, west)?.percent).toBeCloseTo(0.165, 2);
  });

  it('takes the published gradient first', () => {
    // Innsbruck 08/26 publish 0.198 %, which is also what the thresholds give.
    const [west, east] = ends(
      'RWY:RW08 ,-0198,      ,01907, ,OEJ ,0,   ;N47153197,E011195411,0197;',
      'RWY:RW26 ,+0198,      ,01894, ,OEV ,1,   ;N47154182,E011212524,0000;'
    );
    expect(runwaySlope(west, east)).toEqual({ percent: -0.198, published: true });
    expect(
      runwaySlope({ ...west!, gradientPercent: null }, { ...east!, gradientPercent: null })?.percent
    ).toBeCloseTo(-0.198, 1);
  });

  it('turns the published gradient of the other end round when this end has none', () => {
    // Bellona (AGGB): only runway 11 carries the gradient.
    const [eleven, twentyNine] = ends(
      'RWY:RW11 ,-1600,      ,00040, ,    , ,   ;S11180329,E159474281,0000;',
      'RWY:RW29 ,     ,      ,00035, ,    , ,   ;S11181181,E159480301,0000;'
    );
    expect(runwaySlope(twentyNine, eleven)).toEqual({ percent: 1.6, published: true });
  });

  it('gives nothing without both ends', () => {
    const [only] = ends('RWY:RW15 ,     ,      ,07680, ,IASE,0,   ;N39135583,W106522333,0000;');
    expect(runwaySlope(only, undefined)).toBeNull();
    expect(runwaySlope(undefined, undefined)).toBeNull();
    // The same threshold twice is not a runway.
    expect(runwaySlope(only, only)).toBeNull();
  });
});

describe('formatSlopePercent', () => {
  it('writes one decimal with its sign, and level without one', () => {
    expect(formatSlopePercent(0.198)).toBe('+0.2');
    expect(formatSlopePercent(-1.6)).toBe('-1.6');
    expect(formatSlopePercent(-0.04)).toBe('0.0');
    expect(formatSlopePercent(0)).toBe('0.0');
  });
});
