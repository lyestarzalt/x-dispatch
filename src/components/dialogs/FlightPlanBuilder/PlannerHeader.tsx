import { useTranslation } from 'react-i18next';
import {
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  FileUp,
  Link2,
  RotateCcw,
  Route,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { importFmsFile } from '@/lib/flightplan/importFms';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { trackEvent } from '@/queries';
import { useAirportsListQuery } from '@/queries/useAirportsListQuery';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';

interface PlannerHeaderProps {
  hidden: boolean;
  /** The web address of this plan, or null when there is no plan to share yet. */
  shareLink: string | null;
}

/** Title row: open a .fms file, share link, new plan or undo, half or full height, collapse, close. */
export function PlannerHeader({ hidden, shareLink }: PlannerHeaderProps) {
  const { t } = useTranslation();
  const close = usePlanBuilderStore((s) => s.close);
  const panel = usePlanBuilderStore((s) => s.panel);
  const setPanel = usePlanBuilderStore((s) => s.setPanel);
  const compact = panel === 'half';
  const undoDraft = usePlanBuilderStore((s) => s.undoDraft);
  const reset = usePlanBuilderStore((s) => s.reset);
  const restoreDraft = usePlanBuilderStore((s) => s.restoreDraft);
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const routeText = usePlanBuilderStore((s) => s.routeText);

  const isRemoteClient = useIsRemoteClient();
  const { data: airports = [] } = useAirportsListQuery();

  // An X-Plane .fms file opens as this planner's plan, to fly or to edit.
  const handleOpenFile = async () => {
    const result = await window.flightPlanAPI.openFile();
    if (!result) return;
    const loaded = importFmsFile(result.content, airports);
    trackEvent('flight_plan_file_loaded', { success: loaded });
    if (!loaded)
      toastError(
        'flight_plan',
        { action: 'load_plan_file', cause: 'unreadable' },
        t('toolbar.loadPlanFailed')
      );
  };

  const handleCopyLink = async () => {
    if (!shareLink) return;
    await window.appAPI.clipboardWrite(shareLink);
    toast.success(t('common.copiedToClipboard'));
  };

  // The New plan button holds the cleared draft until both new endpoints are selected.
  const handleNewPlan = () => {
    if (undoDraft) restoreDraft(undoDraft);
    else reset();
  };

  return (
    <header className={cn('border-border/30 shrink-0 border-b px-4 py-3', hidden && 'hidden')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Route className="text-primary h-4 w-4 shrink-0" />
          <span className="truncate text-sm font-medium">{t('planBuilder.title')}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* The file dialog opens on the PC, so a tablet is not offered it. */}
          {!isRemoteClient && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              onClick={handleOpenFile}
              tooltip={t('toolbar.tooltips.loadPlan')}
              aria-label={t('toolbar.tooltips.loadPlan')}
            >
              <FileUp className="h-4 w-4" />
            </Button>
          )}
          {/* In the header: the row under the route has no room left beside its status. */}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={handleCopyLink}
            disabled={!shareLink}
            tooltip={t('planBuilder.copyLink')}
            aria-label={t('planBuilder.copyLink')}
          >
            <Link2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className={cn(
              'max-sm:px-1.5',
              undoDraft
                ? 'text-primary bg-primary/10'
                : 'text-muted-foreground hover:text-foreground'
            )}
            onClick={handleNewPlan}
            disabled={!undoDraft && !departure && !arrival && !routeText}
            tooltip={t(undoDraft ? 'common.undo' : 'planBuilder.newPlan')}
          >
            {undoDraft ? (
              <ChevronLeft className="h-3.5 w-3.5" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span className="max-sm:hidden">
              {t(undoDraft ? 'common.undo' : 'planBuilder.newPlan')}
            </span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground/40 hover:text-foreground"
            onClick={() => setPanel(panel === 'half' ? 'full' : 'half')}
            tooltip={compact ? t('planBuilder.fullHeight') : t('planBuilder.halfHeight')}
          >
            {compact ? (
              <ChevronsUpDown className="h-4 w-4" />
            ) : (
              <ChevronsDownUp className="h-4 w-4" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground/40 hover:text-foreground"
            onClick={() => setPanel('rail')}
            tooltip={t('planBuilder.collapse')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={close}
            tooltip={t('common.close')}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
