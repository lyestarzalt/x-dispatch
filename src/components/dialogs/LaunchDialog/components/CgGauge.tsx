import { useTranslation } from 'react-i18next';
import type { LoadedBalance } from '@/lib/performance';
import { cn } from '@/lib/utils/helpers';

/** The limits take the middle of the bar; what lies beyond them stays in sight at either end. */
const LIMITS_FROM = 0.12;
const LIMITS_SPAN = 0.76;

/** How the load stands: in limits, past one of them, or too heavy. */
function standing(balance: LoadedBalance): 'within' | 'forward' | 'aft' | 'overweight' {
  if (balance.overweight) return 'overweight';
  if (balance.shareOfRange < 0) return 'forward';
  if (balance.shareOfRange > 1) return 'aft';
  return 'within';
}

/**
 * Where the centre of gravity falls between its forward and aft limits: the share of the range,
 * a bar with the limits marked, and whether the load is good to fly.
 */
export function CgGauge({ balance, className }: { balance: LoadedBalance; className?: string }) {
  const { t } = useTranslation();
  const state = standing(balance);
  const good = state === 'within';
  const at = LIMITS_FROM + Math.min(1.15, Math.max(-0.15, balance.shareOfRange)) * LIMITS_SPAN;
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground min-w-0 truncate">
          {t('weightBalance.cg.title')}
        </span>
        <span className={cn('shrink-0 font-mono', good ? 'text-foreground' : 'text-destructive')}>
          {t('weightBalance.cg.share', { share: Math.round(balance.shareOfRange * 100) })}
        </span>
      </div>
      <div className="bg-muted relative h-1.5 rounded-full">
        <div
          className={cn(
            'absolute inset-y-0 rounded-full',
            good ? 'bg-success/40' : 'bg-destructive/40'
          )}
          style={{ left: `${LIMITS_FROM * 100}%`, width: `${LIMITS_SPAN * 100}%` }}
        />
        <div
          className={cn(
            'absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded-full',
            good ? 'bg-foreground' : 'bg-destructive'
          )}
          style={{ left: `${at * 100}%` }}
        />
      </div>
      <div className="text-muted-foreground text-2xs flex justify-between tracking-wider uppercase">
        <span>{t('weightBalance.cg.forwardLimit')}</span>
        <span>{t('weightBalance.cg.aftLimit')}</span>
      </div>
      <div className={cn('truncate text-xs', good ? 'text-success' : 'text-destructive')}>
        {t(`weightBalance.cg.${state}`)}
      </div>
    </div>
  );
}
