import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { type WidgetPosition, useDragPosition } from '@/components/Map/hooks/useDragPosition';
import { Button } from '@/components/ui/button';
import { useUnits } from '@/hooks/useUnits';
import { type LoadedBalance, tankCapacities } from '@/lib/performance';
import { cn } from '@/lib/utils/helpers';
import { useLaunchStore } from '@/stores/launchStore';
import type { Aircraft } from '@/types/aircraft';
import { CgGauge } from '../CgGauge';
import { LoadSliderRow } from '../LoadSliderRow';

interface BalanceCardProps {
  aircraft: Aircraft;
  balance: LoadedBalance;
  onClose: () => void;
}

/**
 * The load beside the 3D preview's balance view: where the centre of gravity stands, the weight,
 * and a slider for each station and tank, the same load the Weight & Fuel dialog sets.
 */
export function BalanceCard({ aircraft, balance, onClose }: BalanceCardProps) {
  const { t } = useTranslation();
  const units = useUnits();
  const payload = useLaunchStore((s) => s.payloadWeights);
  const tankPercent = useLaunchStore((s) => s.tankPercentages);
  const setPayload = useLaunchStore((s) => s.setPayloadWeight);
  const setTank = useLaunchStore((s) => s.setTankPercentage);
  const capacities = tankCapacities(aircraft);
  const [place, setPlace] = useState<WidgetPosition>(null);
  const {
    stripRef: card,
    position: at,
    handleMouseDown: drag,
    handleDoubleClick: home,
  } = useDragPosition(place, setPlace);

  return (
    <div
      ref={card}
      className={cn(
        'bg-popover/80 border-border z-10 flex max-h-[calc(100%-1.5rem)] w-72 max-w-[calc(100%-1.5rem)] flex-col gap-3 rounded-lg border p-3 backdrop-blur-sm',
        at ? 'fixed' : 'absolute top-3 left-3'
      )}
      style={at ? { left: at.x, top: at.y } : undefined}
    >
      {/* Dragged by its heading only: a drag on a slider changes the load, not the card's place. */}
      <div
        className="flex cursor-grab items-center gap-2 select-none active:cursor-grabbing"
        onMouseDown={drag}
        onDoubleClick={home}
      >
        <span className="xp-section-heading min-w-0 flex-1 truncate">
          {t('launcher.preview.balance.title')}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
      <CgGauge balance={balance} />
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground min-w-0 truncate">{t('weightBalance.total')}</span>
        <span className={cn('shrink-0 font-mono', balance.overweight && 'text-destructive')}>
          {units.weight(balance.weight)}
          <span className="text-muted-foreground/50 ml-1">
            / {units.weight(aircraft.maxWeight)}
          </span>
        </span>
      </div>
      <div className="-mr-1 min-h-0 space-y-3 overflow-y-auto pr-1">
        {aircraft.payloadStations.length > 0 && (
          <section className="space-y-2">
            <span className="xp-section-heading">{t('weightBalance.payload')}</span>
            {aircraft.payloadStations.map((station, i) => (
              <LoadSliderRow
                key={i}
                label={station.name}
                value={payload[i] ?? 0}
                max={station.maxWeight}
                step={Math.max(1, Math.round(station.maxWeight / 100))}
                onChange={(value) => setPayload(i, value)}
                formatValue={(value) => units.weight(value)}
              />
            ))}
          </section>
        )}
        {aircraft.tankNames.length > 0 && (
          <section className="space-y-2">
            <span className="xp-section-heading">{t('weightBalance.fuel')}</span>
            {aircraft.tankNames.map((name, i) =>
              // A tank the file names but gives no room holds no fuel.
              (capacities[i] ?? 0) > 0 ? (
                <LoadSliderRow
                  key={i}
                  label={name}
                  value={tankPercent[i] ?? 0}
                  max={100}
                  step={1}
                  onChange={(value) => setTank(i, value)}
                  formatValue={(value) =>
                    t('weightBalance.tankValue', {
                      pct: Math.round(value),
                      weight: units.weight(((capacities[i] ?? 0) * value) / 100),
                    })
                  }
                />
              ) : null
            )}
          </section>
        )}
      </div>
    </div>
  );
}
