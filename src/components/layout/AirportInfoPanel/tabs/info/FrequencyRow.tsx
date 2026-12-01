import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AtcBadgeVariant } from '@/lib/networkTraffic/atcRoles';
import { stationUse } from '@/lib/networkTraffic/atis';
import { cn } from '@/lib/utils/helpers';
import { TuneStrip } from './TuneStrip';

export function FrequencyRow({
  row,
  expanded,
  onToggle,
}: {
  row: MergedFreqRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const live = row.live;
  const broadcast = live && stationUse(live.callsign);
  const displayFreq = live?.frequency ?? row.staticFreq ?? '';
  const showName =
    !!row.staticName && row.staticName.trim().toUpperCase() !== row.label.toUpperCase();
  const hasAtisBody = !!live?.atisBody;

  return (
    <li>
      <Button
        variant="ghost"
        onClick={onToggle}
        className={cn(
          'h-auto w-full flex-col items-stretch gap-0 rounded-md px-2.5 py-1.5 text-left',
          live
            ? 'bg-cat-emerald/5 ring-cat-emerald/25 hover:bg-cat-emerald/10 ring-1'
            : 'bg-muted/20 hover:bg-muted/40'
        )}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {live ? (
              <span className="relative flex h-1.5 w-1.5 shrink-0" aria-label={t('common.online')}>
                <span className="bg-cat-emerald/60 absolute inline-flex h-full w-full animate-ping rounded-full" />
                <span className="bg-cat-emerald relative inline-flex h-1.5 w-1.5 rounded-full" />
              </span>
            ) : (
              <span className="bg-muted-foreground/30 h-1.5 w-1.5 shrink-0 rounded-full" />
            )}
            <Badge
              variant={live ? row.badgeVariant : 'outline'}
              className="text-2xs shrink-0 px-1.5 py-0 font-mono font-semibold uppercase"
            >
              {live?.badgeLabel ?? row.label}
            </Badge>
            {/* An ATIS with no arrival or departure twin speaks for both (GitHub #459). */}
            {(broadcast || live?.isAtis) && (
              <span className="text-foreground truncate text-xs font-semibold uppercase">
                {t(
                  broadcast === 'arrival'
                    ? 'airportInfo.conditions.arrivals'
                    : broadcast === 'departure'
                      ? 'airportInfo.conditions.departures'
                      : 'airportInfo.conditions.allTraffic'
                )}
              </span>
            )}
            {live?.atisLetter && (
              <Badge
                variant="cat-emerald"
                className="text-2xs shrink-0 px-1.5 py-0 font-mono font-semibold"
              >
                {t('airportInfo.atisLabel', { letter: live.atisLetter })}
              </Badge>
            )}
            {showName && !live && (
              <span className="text-muted-foreground/70 truncate text-xs">{row.staticName}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                'font-mono text-sm tabular-nums',
                live ? 'text-info' : 'text-foreground'
              )}
            >
              {displayFreq}
            </span>
            <ChevronDown
              className={cn(
                'text-muted-foreground/60 h-3 w-3 shrink-0 transition-transform',
                expanded && 'rotate-180'
              )}
            />
          </div>
        </div>
        {live && (
          <div className="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-2 pl-[1.65rem] text-xs">
            {showName && <span className="truncate">{row.staticName}</span>}
            <span className="text-foreground/80 shrink-0 font-mono">{live.callsign}</span>
            {live.controllerName && <span className="truncate">{live.controllerName}</span>}
          </div>
        )}
      </Button>
      {expanded && (
        <div className="bg-muted/15 mt-1 space-y-2 rounded-md px-2.5 py-2">
          <TuneStrip freq={displayFreq} onTuned={onToggle} />
          {hasAtisBody && live?.atisBody && (
            <pre className="text-muted-foreground font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {live.atisBody}
            </pre>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Renderer-shape row for the merged Frequencies list. A row is either:
 *  - a static apt.dat frequency, optionally enriched with a matched live
 *    network controller (`live` populated)
 *  - a network-only "extra" (CTR, FSS, additional same-role controllers)
 *    where there's no static counterpart (`staticName` / `staticFreq` undefined,
 *    `live` always populated).
 */
export interface MergedFreqRow {
  id: string;
  label: string;
  badgeVariant: AtcBadgeVariant;
  staticName?: string;
  staticFreq?: string;
  live?: {
    badgeLabel: string;
    /** The position is an ATIS broadcast, not a controller. */
    isAtis?: boolean;
    callsign: string;
    controllerName: string;
    frequency: string;
    atisBody?: string;
    /** The ATIS this position broadcasts when it is not an ATIS position itself (IVAO). */
    atisLetter?: string;
  };
}
