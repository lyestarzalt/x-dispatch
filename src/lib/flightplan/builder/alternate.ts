/**
 * A sensible alternate for the destination: a land airport a short diversion
 * away with instrument procedures, paved for anything faster than a piston. The airport list carries no
 * runway lengths, so runway count stands in for size.
 */
import type { Airport } from '@/lib/xplaneServices/dataService';
import type { RangeRingCategory } from '@/types/layers';
import type { NauticalMiles } from '@/types/units';
import { type LatLon, greatCircleNm } from './geometry';

const MIN_NM = 20;
/** How far out the search goes unless Settings → Flight planner says otherwise. */
export const DEFAULT_ALTERNATE_MAX_NM = 150 as NauticalMiles;
/** A single-runway field costs this many miles against a multi-runway one for jets. */
const SINGLE_RUNWAY_PENALTY_NM = 30;

export function suggestAlternate(
  airports: Airport[],
  arrival: LatLon & { icao: string },
  departureIcao: string | null,
  category: RangeRingCategory,
  maxNm: NauticalMiles = DEFAULT_ALTERNATE_MAX_NM
): Airport | null {
  // A filed alternate needs an instrument approach, and a field with published procedures is
  // one SimBrief knows: a private strip's ident may since belong to a heliport (MO50).
  const best = (instrument: boolean): Airport | null => {
    let pick: Airport | null = null;
    let bestScore = Infinity;
    for (const a of airports) {
      if (a.type !== 'land' || a.icao === arrival.icao || a.icao === departureIcao) continue;
      if (a.hasProcedures !== instrument) continue;
      if (category !== 'prop' && a.surfaceType !== 'paved') continue;
      if (a.runwayCount < 1) continue;
      const nm = greatCircleNm(arrival, { latitude: a.lat, longitude: a.lon });
      if (nm < MIN_NM || nm > maxNm) continue;
      const score = nm + (category === 'jet' && a.runwayCount < 2 ? SINGLE_RUNWAY_PENALTY_NM : 0);
      if (score < bestScore) {
        bestScore = score;
        pick = a;
      }
    }
    return pick;
  };
  // A piston may still divert to a field without procedures when no instrument one is in range.
  return best(true) ?? (category === 'prop' ? best(false) : null);
}
