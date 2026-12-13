import { splitSpeedLevel } from './routeTokens';
import type { RouteIssue, RouteToken } from './types';

export interface IndexedToken {
  token: RouteToken;
  /** Position in the resolved token list, which `removeRouteToken` takes. */
  index: number;
}

export interface RouteTokenSummary {
  /** Tokens the resolver could not use: unknown fixes and invalid airways. */
  problems: IndexedToken[];
  /** The issue behind every warning, for the track picker's explanation. */
  routeIssues: RouteIssue[];
  /** Airways used as typed but flagged; a partial track is explained by the track picker. */
  checks: IndexedToken[];
  /** Tokens whose note was dropped (a change to VFR), so the pilot can see it was. */
  trimmed: IndexedToken[];
  /** Fixes and airways in use (ok or flagged). */
  fixCount: number;
  airwayCount: number;
}

const used = (token: RouteToken) => token.status === 'ok' || token.status === 'warning';

/** What the planner says about a resolved route: what it used, what it dropped, what to check. */
export function summarizeRouteTokens(tokens: readonly RouteToken[]): RouteTokenSummary {
  const indexed = tokens.map((token, index) => ({ token, index }));
  return {
    problems: indexed.filter(
      ({ token }) => token.status === 'unknown' || token.status === 'invalid'
    ),
    routeIssues: tokens.flatMap((tk) => (tk.status === 'warning' && tk.issue ? [tk.issue] : [])),
    checks: indexed.filter(
      ({ token }) => token.status === 'warning' && token.issue !== 'trackPartial'
    ),
    // A note with a level is a step climb, which the plan flies; only the rest is dropped.
    trimmed: indexed.filter(
      ({ token }) => token.original && !splitSpeedLevel(token.original)?.level
    ),
    fixCount: tokens.filter((tk) => used(tk) && tk.kind !== 'airway').length,
    airwayCount: tokens.filter((tk) => used(tk) && tk.kind === 'airway').length,
  };
}
