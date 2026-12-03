import { describe, expect, it } from 'vitest';
import type { SimBriefFix } from '@/types/simbrief';
import fixture from './__fixtures__/ofp-v2.json';
import { listOf } from './ofp';
import { locateStepClimbs, parseStepClimbs } from './stepClimbs';

describe('parseStepClimbs', () => {
  it('reads fix and level pairs, leaving out the departure', () => {
    // QTR050 OTHH-KJFK, as SimBrief sent it.
    expect(parseStepClimbs(fixture.general.stepclimb_string)).toEqual([
      { fix: 'BODSO', altitudeFt: 36000, descent: false },
      { fix: 'LIMRI', altitudeFt: 37000, descent: false },
      { fix: 'PELTU', altitudeFt: 38000, descent: false },
    ]);
  });

  it('has no steps for a single cruise level or an empty string', () => {
    expect(parseStepClimbs('LIRF/0340')).toEqual([]);
    expect(parseStepClimbs('')).toEqual([]);
    expect(parseStepClimbs(undefined)).toEqual([]);
  });

  it('marks a step down and skips a repeated level', () => {
    expect(parseStepClimbs('EGLL/0380/ABC/0380/DEF/0360')).toEqual([
      { fix: 'DEF', altitudeFt: 36000, descent: true },
    ]);
  });

  it('stops at a pair it cannot read', () => {
    expect(parseStepClimbs('EGLL/0340/ABC/0360/DEF/S1130')).toEqual([
      { fix: 'ABC', altitudeFt: 36000, descent: false },
    ]);
  });
});

describe('locateStepClimbs', () => {
  const fixes = listOf<SimBriefFix>(fixture.navlog, 'fix');
  const idents = (located: Map<number, unknown>) => [...located.keys()].map((i) => fixes[i]?.ident);

  it('puts a step on the row of its fix, or the first row at the new level', () => {
    const located = locateStepClimbs(fixes, parseStepClimbs(fixture.general.stepclimb_string));
    // BODSO is not in this navlog; DUB is the first row at FL360.
    expect(idents(located)).toEqual(['DUB', 'LIMRI', 'PELTU']);
  });

  it('leaves out a step the navlog never reaches', () => {
    const located = locateStepClimbs(fixes, [{ fix: 'NOPE', altitudeFt: 43000, descent: false }]);
    expect(located.size).toBe(0);
  });
});
