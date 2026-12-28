import { describe, expect, it } from 'vitest';
import { parseCifpRunways } from './cifpRunways';

// Innsbruck (LOWI), cycle 2611: a published gradient on both ends.
const LOWI = [
  'RWY:RW08 ,-0198,      ,01907, ,OEJ ,0,   ;N47153197,E011195411,0197;',
  'RWY:RW26 ,+0198,      ,01894, ,OEV ,1,   ;N47154182,E011212524,0000;',
].join('\n');

describe('parseCifpRunways', () => {
  it('reads the name, threshold elevation, position and published gradient', () => {
    const [first, second] = parseCifpRunways(LOWI);
    expect(first?.name).toBe('08');
    expect(first?.thresholdElevationFt).toBe(1907);
    expect(first?.gradientPercent).toBeCloseTo(-0.198, 6);
    expect(first?.latitude).toBeCloseTo(47 + 15 / 60 + 31.97 / 3600, 6);
    expect(first?.longitude).toBeCloseTo(11 + 19 / 60 + 54.11 / 3600, 6);
    expect(second?.name).toBe('26');
    expect(second?.gradientPercent).toBeCloseTo(0.198, 6);
  });

  it('leaves the gradient null when the line has none, and reads west and south as negative', () => {
    // Denver (KDEN) 16L and Bellona (AGGB) 29.
    const ends = parseCifpRunways(
      [
        'RWY:RW16L,     ,      ,05350, ,ILTT,1,   ;N39534933,W104411250,0000;',
        'RWY:RW29 ,     ,      ,00035, ,    , ,   ;S11181181,E159480301,0000;',
      ].join('\r\n')
    );
    expect(ends.map((end) => end.name)).toEqual(['16L', '29']);
    expect(ends[0]?.gradientPercent).toBeNull();
    expect(ends[0]?.longitude).toBeLessThan(-104);
    expect(ends[1]?.latitude).toBeLessThan(-11);
  });

  it('skips a line without a threshold position, and every other kind of line', () => {
    // Such lines carry the airport elevation on both ends, which would read as a level runway.
    const ends = parseCifpRunways(
      [
        'RWY:RW13 ,     ,      ,03141, ,    , ,   ;',
        'SID:010,5,ADEXI1,RW08,ADEXI,LO,P,C,E   , ,   ,TF;',
      ].join('\n')
    );
    expect(ends).toEqual([]);
  });
});
