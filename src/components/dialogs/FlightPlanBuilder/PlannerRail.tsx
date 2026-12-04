import { useTranslation } from 'react-i18next';
import { ArrowUpDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/helpers';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { RailEnd } from './RailEnd';

interface PlannerRailProps {
  /** The rail stays mounted while the panel is open; it is hidden, not unmounted. */
  hidden: boolean;
  onExpand: () => void;
}

/** Folded planner: a slim rail with the route's ends, same as the airport panel. */
export function PlannerRail({ hidden, onExpand }: PlannerRailProps) {
  const { t } = useTranslation();
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const swapEndpoints = usePlanBuilderStore((s) => s.swapEndpoints);
  return (
    <div className={cn('bg-card flex flex-col items-center py-5', hidden && 'hidden')}>
      <Button
        variant="ghost"
        size="icon"
        className="mb-4 h-8 w-8"
        onClick={onExpand}
        aria-label={t('planBuilder.expand')}
        title={t('planBuilder.expand')}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      {/* Each end opens its airport; the arrows between them swap the two (GitHub #428). */}
      <span
        className="text-muted-foreground flex items-center gap-1 text-sm"
        style={{ writingMode: 'vertical-rl' }}
      >
        <RailEnd icao={departure?.icao} />
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          onClick={swapEndpoints}
          disabled={!departure && !arrival}
          aria-label={t('planBuilder.swap')}
          title={t('planBuilder.swap')}
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
        </Button>
        <RailEnd icao={arrival?.icao} />
      </span>
    </div>
  );
}
