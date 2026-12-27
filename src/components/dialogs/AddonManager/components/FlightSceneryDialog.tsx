import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { FlightScenery } from '@/hooks/useFlightScenery';
import { errorMessage } from '@/lib/utils/errors';
import { toastError } from '@/lib/utils/toastError';
import { useProfileApply } from '@/queries/useAddonManager';

interface FlightSceneryDialogProps {
  open: boolean;
  flight: FlightScenery | null;
  /** `EDDM to EDDH`, for the heading. */
  routeLabel: string;
  /** Replaces the flight's own heading and description, for a selection made on the map. */
  title?: string;
  description?: string;
  onClose: () => void;
}

function PackList({ title, packs }: { title: string; packs: string[] }) {
  if (packs.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <p className="xp-section-heading">{title}</p>
      <ul className="max-h-40 space-y-0.5 overflow-y-auto">
        {packs.map((pack) => (
          <li key={pack} className="truncate font-mono text-xs" title={pack}>
            {pack}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What switching to "only what this flight needs" would change, before it is done. */
export function FlightSceneryDialog({
  open,
  flight,
  routeLabel,
  title,
  description,
  onClose,
}: FlightSceneryDialogProps) {
  const { t } = useTranslation();
  const apply = useProfileApply();
  if (!flight) return null;
  const { enable, disable, needed } = flight.selection;
  const nothing = enable.length === 0 && disable.length === 0;

  const handleApply = async () => {
    try {
      await apply.mutateAsync({ target: flight.setup, remember: true });
      toast.success(t('addonManager.flightScenery.applied', { count: needed }));
      onClose();
    } catch (e) {
      toastError('addon_manager', { action: 'profile_apply', cause: e }, errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title ?? t('addonManager.flightScenery.title')}</DialogTitle>
          <DialogDescription>
            {description ?? t('addonManager.flightScenery.description', { route: routeLabel })}
          </DialogDescription>
        </DialogHeader>
        {nothing ? (
          <p className="text-muted-foreground text-sm">{t('addonManager.flightScenery.nothing')}</p>
        ) : (
          <div className="space-y-4">
            <PackList
              title={t('addonManager.flightScenery.switchOn', { count: enable.length })}
              packs={enable}
            />
            <PackList
              title={t('addonManager.flightScenery.switchOff', { count: disable.length })}
              packs={disable}
            />
            <p className="text-muted-foreground text-xs">{t('addonManager.flightScenery.note')}</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" onClick={handleApply} disabled={nothing || apply.isPending}>
            {apply.isPending ? <Spinner /> : t('addonManager.flightScenery.apply')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
