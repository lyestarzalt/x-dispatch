import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Mountain, PlaneTakeoff, Save } from 'lucide-react';
import { toast } from 'sonner';
import { StripToggle } from '@/components/layout/FlightPlanBar/StripToggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { trackEvent } from '@/queries';
import { useMapStore } from '@/stores/mapStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import type { MarkVisit } from './hooks/usePlanVisit';

interface PlannerFooterProps {
  hidden: boolean;
  /** The route is resolved: the profile, the strip and Save need a plan. */
  ready: boolean;
  markVisit: MarkVisit;
}

/** Bottom row: profile, flight strip, start at departure, save to X-Plane. */
export function PlannerFooter({ hidden, ready, markVisit }: PlannerFooterProps) {
  const { t } = useTranslation();
  const savedPath = usePlanBuilderStore((s) => s.savedPath);
  const showOnMap = usePlanBuilderStore((s) => s.showOnMap);
  const startAtDeparture = usePlanBuilderStore((s) => s.startAtDeparture);
  const saveToXPlane = usePlanBuilderStore((s) => s.saveToXPlane);
  const departure = usePlanBuilderStore((s) => s.departure);
  const profileStripOpen = useMapStore((s) => s.profileStripOpen);
  const setProfileStripOpen = useMapStore((s) => s.setProfileStripOpen);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const path = await saveToXPlane();
      if (path) {
        trackEvent('flight_plan_saved', {});
        markVisit({ saved: true });
        toast.success(t('planBuilder.saved', { path }));
      }
    } catch (err) {
      toastError(
        'flight_plan',
        { action: 'save_plan', cause: err },
        t('planBuilder.saveFailed', { error: (err as Error).message })
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <footer
      className={cn('border-border/30 shrink-0 space-y-2 border-t px-4 py-3', hidden && 'hidden')}
    >
      {savedPath && (
        <p className="text-success flex min-w-0 items-center gap-1.5 text-xs" title={savedPath}>
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-mono">
            {t('planBuilder.savedAs', { file: savedPath.split(/[\\/]/).pop() })}
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant={profileStripOpen ? 'secondary' : 'ghost'}
          size="xs"
          className="max-sm:px-1.5"
          onClick={() => setProfileStripOpen(!profileStripOpen)}
          disabled={!ready}
          aria-pressed={profileStripOpen}
          tooltip={profileStripOpen ? t('profile.hide') : t('profile.show')}
        >
          <Mountain className="h-3.5 w-3.5" />
          <span className="max-sm:hidden">{t('planBuilder.profileShort')}</span>
        </Button>
        <StripToggle className="mr-auto" onDraw={ready ? showOnMap : undefined} />
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            startAtDeparture();
            markVisit({ startSet: true });
          }}
          disabled={!departure}
          tooltip={t('planBuilder.setStart')}
          className="max-sm:px-1.5"
        >
          <PlaneTakeoff className="h-3.5 w-3.5" />
          <span className="max-sm:hidden">{t('planBuilder.setStart')}</span>
        </Button>
        <Button size="xs" onClick={handleSave} disabled={!ready || saving}>
          <Save className="h-3.5 w-3.5" />
          {t('planBuilder.save')}
        </Button>
      </div>
    </footer>
  );
}
