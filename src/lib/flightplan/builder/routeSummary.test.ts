import { describe, expect, it } from 'vitest';
import { summarizeRouteTokens } from './routeSummary';
import type { RouteToken } from './types';

const tk = (text: string, over: Partial<RouteToken> = {}): RouteToken => ({
  text,
  kind: 'fix',
  status: 'ok',
  ...over,
});

describe('summarizeRouteTokens', () => {
  it('is empty for an empty route', () => {
    expect(summarizeRouteTokens([])).toEqual({
      problems: [],
      routeIssues: [],
      checks: [],
      trimmed: [],
      fixCount: 0,
      airwayCount: 0,
    });
  });

  it('counts used fixes and airways, flagged ones included', () => {
    const tokens = [
      tk('ANDIK'),
      tk('UL980', { kind: 'airway', status: 'warning', issue: 'airwayLevel' }),
      tk('TULIP', { status: 'unknown' }),
      tk('UN872', { kind: 'airway', status: 'invalid' }),
    ];
    const summary = summarizeRouteTokens(tokens);
    expect(summary.fixCount).toBe(1);
    expect(summary.airwayCount).toBe(1);
    expect(summary.problems.map((p) => p.index)).toEqual([2, 3]);
  });

  it('lists warnings to check, but leaves a partial track to the track picker', () => {
    const tokens = [
      tk('UL980', { kind: 'airway', status: 'warning', issue: 'airwayLevel' }),
      tk('NATA', { kind: 'airway', status: 'warning', issue: 'trackPartial' }),
    ];
    const summary = summarizeRouteTokens(tokens);
    expect(summary.checks.map((c) => c.token.text)).toEqual(['UL980']);
    expect(summary.routeIssues).toEqual(['airwayLevel', 'trackPartial']);
  });

  it('keeps the index of a trimmed token so it can be removed', () => {
    const tokens = [tk('ANDIK'), tk('LAM', { original: 'LAM/N0120VFR' })];
    expect(summarizeRouteTokens(tokens).trimmed).toEqual([{ token: tokens[1], index: 1 }]);
  });

  it('does not count a step climb as dropped', () => {
    const tokens = [tk('ANDIK'), tk('LAM', { original: 'LAM/N0475F350' })];
    expect(summarizeRouteTokens(tokens).trimmed).toEqual([]);
  });
});
