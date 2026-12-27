import type { DispatchDraft } from './dispatchDraft';

/**
 * SimBrief's airport list is smaller than X-Plane's: a private strip the planner knows (1CD2)
 * can be missing, and a generation from or to it is refused. SimBrief's airport lookup is
 * closed to this app (`FORBIDDEN_ENDPOINT`, 2026-12-27), so the refusal itself is the only
 * way to learn it; the airport is then remembered for the session and not sent again.
 */

/**
 * The airport SimBrief says it does not have, from a refusal's reason. Its wording, seen
 * 2026-12-27: `Unknown departure airport (1CD2)`, `Unknown arrival airport (1CD2)`.
 */
export function unknownAirportIn(reason: string): string | null {
  return (
    /\bunknown\b[^()]*\bairport\s*\(([A-Z0-9]{3,7})\)/i.exec(reason)?.[1]?.toUpperCase() ?? null
  );
}

const AIRPORT_FIELDS = ['origin', 'destination', 'alternate'] as const;
export type AirportField = (typeof AIRPORT_FIELDS)[number];

/** The draft's airport fields that hold an airport SimBrief said it does not have. */
export function unknownAirportFields(draft: DispatchDraft, unknown: string[]): AirportField[] {
  return AIRPORT_FIELDS.filter((field) => unknown.includes(draft[field].trim().toUpperCase()));
}
