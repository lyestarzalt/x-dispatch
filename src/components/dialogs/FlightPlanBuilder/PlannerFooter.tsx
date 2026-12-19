import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, Mountain, PlaneTakeoff, Save } from 'lucide-react';
import { toast } from 'sonner';
import { StripToggle } from '@/components/layout/FlightPlanBar/StripToggle';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { fmsFileStem } from '@/lib/flightplan/builder/fmsWriter';
import {
  PLAN_EXPORT_FORMATS,
  type PlanExportFormatId,
  planExportFormat,
} from '@/lib/flightplan/export/formats';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { trackEvent } from '@/queries';
import { useMapStore } from '@/stores/mapStore';
import { PlanExportError, usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { SaveAsDialog } from './SaveAsDialog';
import { SendToSimbriefButton } from './SendToSimbriefButton';
import type { MarkVisit } from './hooks/usePlanVisit';

interface PlannerFooterProps {
  hidden: boolean;
  /** The route is resolved: the profile, the strip and Save need a plan. */
  ready: boolean;
  markVisit: MarkVisit;
}

const XPLANE: PlanExportFormatId = 'xplane';

/** Bottom row: profile, flight strip, start at departure, save to X-Plane or an add-on. */
export function PlannerFooter({ hidden, ready, markVisit }: PlannerFooterProps) {
  const { t } = useTranslation();
  const savedPath = usePlanBuilderStore((s) => s.savedPath);
  const showOnMap = usePlanBuilderStore((s) => s.showOnMap);
  const startAtDeparture = usePlanBuilderStore((s) => s.startAtDeparture);
  const exportPlan = usePlanBuilderStore((s) => s.exportPlan);
  const departure = usePlanBuilderStore((s) => s.departure);
  const arrival = usePlanBuilderStore((s) => s.arrival);
  const profileStripOpen = useMapStore((s) => s.profileStripOpen);
  const setProfileStripOpen = useMapStore((s) => s.setProfileStripOpen);
  const plannerSettings = useSettingsStore((s) => s.planner);
  const [saving, setSaving] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);

  const defaultFormat = plannerSettings.exportFormat;
  const otherFormats = PLAN_EXPORT_FORMATS.filter((f) => f.id !== defaultFormat);

  const handleSave = async (format: PlanExportFormatId, name?: string) => {
    setSaving(true);
    try {
      const path = await exportPlan(format, name);
      if (path) {
        trackEvent('flight_plan_saved', {});
        markVisit({ saved: true });
        toast.success(t('planBuilder.saved', { path }));
      }
    } catch (err) {
      const notFound = err instanceof PlanExportError && err.code === 'aircraft_not_found';
      toastError(
        'flight_plan',
        { action: 'save_plan', cause: err },
        notFound
          ? t('planBuilder.aircraftNotFound', { addon: planExportFormat(format).label })
          : t('planBuilder.saveFailed', { error: (err as Error).message })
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
      {/* Two rows: what to look at and where to start, then where the plan goes. */}
      <div className="flex items-center gap-2">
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
      </div>
      <div className="flex items-center justify-between gap-2">
        <SendToSimbriefButton ready={ready} />
        <div className="ml-auto flex min-w-0 items-center">
          <Button
            size="xs"
            className="min-w-0 rounded-r-none"
            onClick={() =>
              plannerSettings.askFileName ? setSaveAsOpen(true) : void handleSave(defaultFormat)
            }
            disabled={!ready || saving}
          >
            <Save className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {defaultFormat === XPLANE
                ? t('planBuilder.save')
                : t('planBuilder.saveTo', { target: planExportFormat(defaultFormat).label })}
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="xs"
                className="border-primary-foreground/20 shrink-0 rounded-l-none border-l px-1.5"
                disabled={!ready || saving}
                aria-label={t('planBuilder.saveFor')}
                tooltip={t('planBuilder.saveFor')}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => void handleSave(defaultFormat)}>
                <span>{planExportFormat(defaultFormat).label}</span>
                <span className="text-muted-foreground ml-auto text-xs">
                  {t('planBuilder.defaultFormat')}
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {otherFormats.map((format) => (
                <DropdownMenuItem key={format.id} onSelect={() => void handleSave(format.id)}>
                  {format.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSaveAsOpen(true)}>
                {t('planBuilder.saveAs.menu')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <SaveAsDialog
        open={saveAsOpen}
        onOpenChange={setSaveAsOpen}
        defaultName={departure && arrival ? fmsFileStem(departure.icao, arrival.icao) : ''}
        defaultFormat={defaultFormat}
        onSave={(format, name) => void handleSave(format, name)}
      />
    </footer>
  );
}
