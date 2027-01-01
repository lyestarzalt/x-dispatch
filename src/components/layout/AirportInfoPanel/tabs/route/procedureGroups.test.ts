import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { parseCIFP } from '@/lib/parsers/nav/cifpParser';
import type { ResolvedProcedure } from '@/types/navigation';
import {
  branchVariants,
  groupProcedures,
  needsRadarVectors,
  variantSpread,
} from './procedureGroups';

const star = (name: string, runway?: string, transition?: string) =>
  ({ type: 'STAR', name, runway, transition, waypoints: [] }) as unknown as ResolvedProcedure;

// KEYW: two STARs, each with six transitions into runways 09 and 27 (GitHub #402).
const TRANSITIONS = ['CYAAA', 'EBAYY', 'ENEME', 'IISLY', 'MAYKO', 'MOLIE'];
const keyw = ['FNTSY1', 'KRAKN1'].flatMap((name) =>
  ['RW09', 'RW27'].flatMap((runway) => TRANSITIONS.map((tr) => star(name, runway, tr)))
);

describe('groupProcedures', () => {
  it('counts a procedure once however many runway and transition pairs it has', () => {
    const groups = groupProcedures(keyw);
    expect(groups.map((g) => g.name)).toEqual(['FNTSY1', 'KRAKN1']);
    expect(groups[0]?.variants).toHaveLength(12);
  });
});

describe('variantSpread', () => {
  it('counts each transition and runway once', () => {
    const [fntsy] = groupProcedures(keyw);
    expect(variantSpread(fntsy!.variants)).toEqual({ transitions: 6, runways: 2 });
  });

  it('counts nothing for a side the procedure does not have', () => {
    expect(variantSpread([star('ABC1', 'RW09'), star('ABC1', 'RW27')])).toEqual({
      transitions: 0,
      runways: 2,
    });
  });
});

describe('branchVariants', () => {
  // KEWR PORTT4: four transitions from each of runways 22L and 22R (GitHub #528).
  const portt = ['RW22L', 'RW22R'].flatMap((runway) =>
    ['BIGGY', 'ELIOT', 'LANNA', 'PARKE'].map((tr) => star('PORTT4', runway, tr))
  );

  it('puts a SID under its runways, each with its transitions', () => {
    const branches = branchVariants(portt, 'runway');
    expect(branches.map((b) => b.key)).toEqual(['RW22L', 'RW22R']);
    expect(branches[0]?.variants.map((v) => v.transition)).toEqual([
      'BIGGY',
      'ELIOT',
      'LANNA',
      'PARKE',
    ]);
  });

  it('puts a STAR under its transitions, each with its runways', () => {
    const [fntsy] = groupProcedures(keyw);
    const branches = branchVariants(fntsy!.variants, 'transition');
    expect(branches.map((b) => b.key)).toEqual(TRANSITIONS);
    expect(branches[0]?.variants.map((v) => v.runway)).toEqual(['RW09', 'RW27']);
  });

  it('keeps a variant without that side as a row of its own', () => {
    const branches = branchVariants(
      [star('ABC1', 'RW09', 'ONE'), star('ABC1', 'RW09'), star('ABC1', 'RW27')],
      'transition'
    );
    expect(branches.map((b) => [b.key, b.variants.length])).toEqual([
      ['ONE', 1],
      [null, 1],
      [null, 1],
    ]);
  });
});

describe('needsRadarVectors', () => {
  // KEWR, X-Plane 12 default data: the ILS 11 starts at JARIT, an intermediate fix, with no
  // IAF; the ILS 04R has the KILMA transition (GitHub #457).
  const kewr = parseCIFP(
    readFileSync(
      resolve(__dirname, '../../../../../lib/parsers/nav/__fixtures__/kewr-ils-11-04r.cifp.txt'),
      'utf8'
    ),
    'KEWR'
  ).approaches as unknown as ResolvedProcedure[];
  const variants = (name: string) => groupProcedures(kewr).find((g) => g.name === name)!.variants;

  it('is true for an approach with no transition and no initial approach fix', () => {
    expect(needsRadarVectors(variants('I11'))).toBe(true);
  });

  it('is false for an approach with a transition from an IAF', () => {
    expect(needsRadarVectors(variants('I04R'))).toBe(false);
  });

  it('is false for a SID or STAR, whatever its legs', () => {
    expect(needsRadarVectors(keyw.slice(0, 1))).toBe(false);
    expect(needsRadarVectors([])).toBe(false);
  });

  it('is false for an approach that is not an ILS or a localizer', () => {
    const ndb = variants('I11').map((v) => ({ ...v, approachType: 'N' }));
    expect(needsRadarVectors(ndb)).toBe(false);
  });

  it('is false when the final segment itself has a course reversal', () => {
    const [ils11] = variants('I11');
    const withTurn = {
      ...ils11!,
      waypoints: ils11!.waypoints.map((wp, i) => (i === 0 ? { ...wp, pathTerminator: 'PI' } : wp)),
    } as ResolvedProcedure;
    expect(needsRadarVectors([withTurn])).toBe(false);
  });
});
