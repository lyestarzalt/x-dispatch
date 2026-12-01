import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { IcaoCode } from '@/components/ui/icao-code';
import type { Airport } from '@/lib/xplaneServices/dataService';
import { GateSizeTag, smallerStandCode } from './GateSizeTag';
import { TrafficCounts, useExploreTraffic } from './TrafficCounts';
import { FEATURED_ROUTES } from './featuredRoutes';

interface RoutesTabProps {
  airports: Airport[];
  /** A city pair was picked: it becomes the plan's departure and arrival. */
  onPlanRoute: (from: string, to: string) => void;
}

export function RoutesTab({ airports, onPlanRoute }: RoutesTabProps) {
  // Only routes the user can actually fly: both ends must be in X-Plane's database.
  const routes = useMemo(() => {
    const byIcao = new Map(airports.map((a) => [a.icao, a]));
    return FEATURED_ROUTES.filter((route) => byIcao.has(route.from) && byIcao.has(route.to)).map(
      (route) => ({
        ...route,
        standCode: smallerStandCode(
          byIcao.get(route.from)?.maxStandCode,
          byIcao.get(route.to)?.maxStandCode
        ),
      })
    );
  }, [airports]);

  const traffic = useExploreTraffic();

  return (
    <div className="space-y-0.5">
      {routes.map((route) => {
        const fromTraffic = traffic.get(route.from);
        const toTraffic = traffic.get(route.to);
        return (
          <button
            key={`${route.from}-${route.to}`}
            onClick={() => onPlanRoute(route.from, route.to)}
            className="group hover:bg-muted/50 flex w-full min-w-0 flex-col gap-0.5 overflow-hidden rounded px-2 py-1.5 text-left transition-colors"
          >
            <span className="flex w-full min-w-0 items-center gap-2">
              <IcaoCode className="text-info shrink-0 text-sm">{route.from}</IcaoCode>
              <TrafficCounts counts={fromTraffic} />
              <ArrowRight className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
              <IcaoCode className="text-info shrink-0 text-sm">{route.to}</IcaoCode>
              <TrafficCounts counts={toTraffic} />
            </span>
            {/* A line of its own, so a long name reads in full (GitHub #466). The gate size
                sits here too: beside two airports' counts it ran out of room. */}
            <span className="flex w-full min-w-0 items-baseline gap-2">
              <span className="xp-label min-w-0">{route.name}</span>
              <GateSizeTag className="ml-auto shrink-0" code={route.standCode} forRoute />
            </span>
          </button>
        );
      })}
    </div>
  );
}
