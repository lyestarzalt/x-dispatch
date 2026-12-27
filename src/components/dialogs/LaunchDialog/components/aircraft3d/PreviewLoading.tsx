import { motion } from 'motion/react';
import { Progress } from '@/components/ui/progress';
import { overlayFade } from '@/lib/motionPresets';
import { cn } from '@/lib/utils/helpers';

/** The bar's sweep while how far along cannot be told: one pass a little over a second. */
const SWEEP = { duration: 1.3, ease: 'easeInOut', repeat: Infinity } as const;
const SWEEP_FROM_TO = ['-40%', '100%'];
const BAR_CLASS = 'h-1 w-56 max-w-[60%]';

interface PreviewLoadingProps {
  /** What is being waited for, in the pilot's language. */
  label: string;
  /** How far along, 0 to 1; null when it cannot be told, and the bar sweeps. */
  share: number | null;
  /** Over black, as a film's own dark is; otherwise over the dialog's own background. */
  film?: boolean;
}

/**
 * What the 3D view shows while its picture is not ready: one line and a thin bar, so the
 * aircraft, a tour or the hangar after a tour is first seen finished, never while it is put
 * together. Lets clicks through: a click on the view still calls a tour off.
 */
export function PreviewLoading({ label, share, film = false }: PreviewLoadingProps) {
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={overlayFade}
      className={cn(
        'pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 p-6',
        film ? 'bg-black' : 'bg-background'
      )}
    >
      <p
        className={cn(
          'max-w-full min-w-0 truncate text-sm',
          film ? 'font-light text-white/80' : 'text-muted-foreground'
        )}
      >
        {label}
      </p>
      {share === null ? (
        <div className={cn('bg-secondary relative overflow-hidden rounded-full', BAR_CLASS)}>
          <motion.div
            className="bg-primary absolute inset-y-0 w-2/5 rounded-full"
            animate={{ left: SWEEP_FROM_TO }}
            transition={SWEEP}
          />
        </div>
      ) : (
        <Progress
          value={Math.round(share * 100)}
          aria-label={label}
          className={cn(BAR_CLASS, '[&>div]:duration-500 [&>div]:ease-out')}
        />
      )}
    </motion.div>
  );
}
