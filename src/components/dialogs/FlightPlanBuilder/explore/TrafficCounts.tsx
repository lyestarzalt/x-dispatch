import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { PlaneLanding, PlaneTakeoff } from 'lucide-react';
import { trafficCountsByAirport } from '@/lib/networkTraffic/stations';
import { cn } from '@/lib/utils/helpers';
import { useNetworkTraffic } from '@/queries/useNetworkTraffic';

export interface AirportTraffic {
  departures: number;
  arrivals: number;
}

/**
 * Filed departures and arrivals per airport (upper-case ICAO) on the network switched on
 * in the card's picker; empty while neither is.
 */
export function useExploreTraffic(): Map<string, AirportTraffic> {
  const { pilots } = useNetworkTraffic();
  return useMemo(() => trafficCountsByAirport(pilots), [pilots]);
}

/** Departures and arrivals at one airport, as every Explore list shows them. */
export function TrafficCounts({
  counts,
  className,
}: {
  counts: AirportTraffic | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!counts) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-2 text-xs', className)}>
      <span
        className="text-cat-emerald flex items-center gap-1"
        aria-label={`${counts.departures} ${t('airportInfo.conditions.departures')}`}
      >
        <PlaneTakeoff className="h-3 w-3" />
        <span className="font-mono tabular-nums">{counts.departures}</span>
      </span>
      <span
        className="text-cat-amber flex items-center gap-1"
        aria-label={`${counts.arrivals} ${t('airportInfo.conditions.arrivals')}`}
      >
        <PlaneLanding className="h-3 w-3" />
        <span className="font-mono tabular-nums">{counts.arrivals}</span>
      </span>
    </span>
  );
}
