import { useUnits } from '@/hooks/useUnits';
import { runwaySlope } from '@/lib/airports/runwaySlope';
import { type SurfaceKind, surfaceKind } from '@/lib/airports/surface';
import { getRunwayTrueHeading } from '@/lib/parsers/apt/runwayHelper';
import { runwayLengthFeet } from '@/lib/utils/geomath';
import { normalize360 } from '@/lib/utils/math';
import type { Runway } from '@/types/apt';
import type { CifpRunwayEnd, Navaid } from '@/types/navigation';
import type { EndUse } from './ActiveRunwayLine';
import { RunwayEndCard } from './RunwayEndCard';
import { runwayEndKey } from './runwayEndKey';

const SURFACE_NAMES: Partial<Record<SurfaceKind, string>> = {
  asphalt: 'Asphalt',
  concrete: 'Concrete',
  grass: 'Grass',
  dirt: 'Dirt',
  gravel: 'Gravel',
  water: 'Water',
  snow: 'Snow',
};

/**
 * One runway as two end cards, kept together as a pair. Nearly everything the
 * panel shows belongs to an end (active, ILS, displaced threshold), so each
 * end gets its own card rather than sharing a "06/24" row.
 */
export function RunwayRow({
  runway,
  ilsByEnd,
  gsByEnd,
  cifpEnds,
  endUse,
  activeEndsOnly = false,
}: {
  runway: Runway;
  ilsByEnd: Map<string, Navaid>;
  gsByEnd: Map<string, Navaid>;
  /** The runway ends of the airport's CIFP file by end key: where the slope comes from. */
  cifpEnds: Map<string, CifpRunwayEnd>;
  endUse: Map<string, EndUse>;
  /** The compact list: only the ends in use, not the other end of their runway. */
  activeEndsOnly?: boolean;
}) {
  const units = useUnits();
  const lengthDisplay = units.length(runwayLengthFeet(runway.ends[0], runway.ends[1]));
  // Use an em-dash for missing surface metadata so the row stays scannable
  // without drawing attention to "Unknown" data.
  const kind = surfaceKind(runway.surface_type);
  const surface = (kind && SURFACE_NAMES[kind]) ?? '—';

  const headingFromFirstEnd = getRunwayTrueHeading(runway);

  // The active end reads first within its pair.
  const secondOnly =
    endUse.has(runwayEndKey(runway.ends[1].name)) && !endUse.has(runwayEndKey(runway.ends[0].name));
  const pairOrder: readonly (0 | 1)[] = secondOnly ? [1, 0] : [0, 1];
  const endOrder = activeEndsOnly
    ? pairOrder.filter((i) => endUse.has(runwayEndKey(runway.ends[i].name)))
    : pairOrder;

  return (
    <li className="space-y-1">
      {endOrder.map((endIndex) => {
        const end = runway.ends[endIndex];
        const key = runwayEndKey(end.name);
        const otherKey = runwayEndKey(runway.ends[endIndex === 0 ? 1 : 0].name);
        const heading = normalize360(headingFromFirstEnd + (endIndex === 0 ? 0 : 180));
        return (
          <RunwayEndCard
            key={endIndex}
            runway={runway}
            endIndex={endIndex}
            lengthDisplay={lengthDisplay}
            surface={surface}
            courseDisplay={units.course(heading, end.latitude, end.longitude)}
            slope={runwaySlope(cifpEnds.get(key), cifpEnds.get(otherKey))}
            ils={ilsByEnd.get(key)}
            gs={gsByEnd.get(key)}
            use={endUse.get(key) ?? null}
          />
        );
      })}
    </li>
  );
}
