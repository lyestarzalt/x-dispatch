import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cloud, ExternalLink, Fuel, Gauge, RefreshCw, Route, X } from 'lucide-react';
import { toast } from 'sonner';
import { NavigraphSignInDialog } from '@/components/dialogs/NavigraphSignInDialog';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogPanel,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { useCoverMap } from '@/hooks/useMapCover';
import { describeSimbriefError } from '@/lib/simbrief/fetchError';
import { parseTimestamp } from '@/lib/simbrief/ofp';
import { formatRelativeTime } from '@/lib/utils/format/relativeTime';
import { cn } from '@/lib/utils/helpers';
import { useTrackFeatureOpened } from '@/queries';
import { useNavigraphStatus } from '@/queries/useNavigraphQuery';
import {
  useSimbriefFetch,
  useSimbriefFlightplanFetch,
  useSimbriefFlightplans,
} from '@/queries/useSimbriefQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { SimBriefOFP } from '@/types/simbrief';
import { FULL_SCREEN_DIALOG, FULL_SCREEN_DIALOG_HEADER } from '../fullScreenDialog';
import { DispatchHeader } from './components/DispatchHeader';
import { FmsExportMenu } from './components/FmsExportMenu';
import { FuelWeightsTab } from './components/FuelWeightsTab';
import { NoOfpPrompt } from './components/NoOfpPrompt';
import { PerformanceTab } from './components/PerformanceTab';
import { RecentPlansMenu } from './components/RecentPlansMenu';
import { RouteTab } from './components/RouteTab';
import { WeatherTab } from './components/WeatherTab';

interface SimbriefDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function SimbriefDialog({ open, onClose }: SimbriefDialogProps) {
  useTrackFeatureOpened('simbrief', open);
  useCoverMap(open);
  const { t, i18n } = useTranslation();
  const { simbrief } = useSettingsStore();
  // A link can bring its own pilot ID for this dialog session; it is never saved.
  const pilotIdOverride = useFlightPlanStore((s) => s.simbriefPilotIdOverride);
  const autoFetch = useFlightPlanStore((s) => s.simbriefAutoFetch);
  const clearSimbriefAutoFetch = useFlightPlanStore((s) => s.clearSimbriefAutoFetch);
  const { loadFromSimbrief } = useFlightPlanStore();
  const simbriefData = useFlightPlanStore((s) => s.simbriefData);
  const { signedIn } = useNavigraphStatus();
  const fetchMutation = useSimbriefFetch();
  const isRemoteClient = useIsRemoteClient();
  const { data: recent = [] } = useSimbriefFlightplans(open && signedIn);
  const flightplan = useSimbriefFlightplanFetch();
  const [signInOpen, setSignInOpen] = useState(false);
  // What Refresh fetches on a click, and the quiet read of the latest OFP when the dialog
  // opens with none, which is not counted as an import.
  const peekMutation = useSimbriefFetch({ track: false });
  // The OFP fetched or created in this dialog, before it is imported.
  const [shown, setShown] = useState<SimBriefOFP | null>(null);

  // Whose latest OFP: a link's pilot, else the signed-in pilot (`null`), else the Pilot ID
  // from Settings. `undefined` when there is none of them.
  const user: string | null | undefined =
    pilotIdOverride ?? (signedIn ? null : simbrief.pilotId || undefined);

  // A fresh OFP wins over previously imported data; otherwise fall back to the in-memory OFP
  // so re-opening the dialog after import shows the tabbed view.
  const ofp = shown ?? simbriefData;
  const hasOfp = !!ofp;
  const apiUnit = ofp?.params.units ?? 'lbs';
  const imported = !!ofp && simbriefData?.params.request_id === ofp.params.request_id;
  const generated = ofp ? parseTimestamp(ofp.params.time_generated) : null;

  const handleOpenPDF = () => {
    if (ofp?.files.pdf.link) {
      window.appAPI.openExternal(ofp.files.directory + ofp.files.pdf.link);
    }
  };

  const { mutate: fetchOfp } = fetchMutation;
  const { mutate: peekOfp } = peekMutation;
  const handleFetch = () => {
    if (user !== undefined) fetchOfp(user, { onSuccess: setShown });
  };

  useEffect(() => {
    if (!open || !autoFetch) return;
    clearSimbriefAutoFetch();
    if (user !== undefined) fetchOfp(user, { onSuccess: setShown });
  }, [open, autoFetch, user, clearSimbriefAutoFetch, fetchOfp]);

  // With no OFP in hand the latest one is read once, so a pilot who has one opens straight
  // on its briefing.
  useEffect(() => {
    if (!open || autoFetch || hasOfp || user === undefined) return;
    peekOfp(user, { onSuccess: setShown });
  }, [open, autoFetch, hasOfp, user, peekOfp]);

  // Settings opens on the SimBrief tab; this dialog closes first so the two never stack.
  const handleOpenSettings = () => {
    onClose();
    useAppStore.getState().openSettings('simbrief');
  };

  // A new OFP is made from a plan, in the planner's SimBrief pane.
  const handleOpenPlanner = () => {
    onClose();
    usePlanBuilderStore.getState().open();
  };

  // Another of the pilot's recent plans, read in full in place of the one shown.
  const handlePickRecent = (id: string) => {
    flightplan.mutate(id, {
      onSuccess: setShown,
      onError: (error) => toast.error(describeSimbriefError(error, t)),
    });
  };

  const handleImport = () => {
    if (ofp) {
      loadFromSimbrief(ofp);
      onClose();
    }
  };

  // Nothing to read: a small prompt, not an empty full-screen window.
  if (!ofp) {
    return (
      <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
        <DialogContent className="max-w-md">
          <DialogTitle className="sr-only">{t('simbrief.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('simbrief.description')}</DialogDescription>
          <NoOfpPrompt
            canFetch={user !== undefined}
            pending={fetchMutation.isPending || peekMutation.isPending}
            error={fetchMutation.error ?? peekMutation.error}
            canSignIn={!isRemoteClient}
            onFetch={handleFetch}
            onOpenPlanner={handleOpenPlanner}
            onSignIn={() => setSignInOpen(true)}
            onOpenSettings={handleOpenSettings}
          />
        </DialogContent>
        <NavigraphSignInDialog open={signInOpen} onOpenChange={setSignInOpen} />
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPanel className={cn(FULL_SCREEN_DIALOG, 'mx-auto max-w-5xl flex-col')}>
        {/* Title row: who the plan comes from, how fresh it is */}
        <div className={FULL_SCREEN_DIALOG_HEADER}>
          <div className="flex min-w-0 items-center gap-4">
            <SimbriefLogo size="md" />
            <DialogTitle className="truncate text-sm font-medium">
              {t('simbrief.title')}
            </DialogTitle>
            <DialogDescription className="sr-only">{t('simbrief.description')}</DialogDescription>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <>
              <p className="text-muted-foreground text-xs">
                {generated
                  ? t('simbriefDialog.header.generated', {
                      time: generated.toISOString().slice(11, 16) + 'Z',
                      ago: formatRelativeTime(generated, i18n.language),
                    })
                  : t('simbriefDialog.header.airac', { cycle: ofp.params.airac })}
                {generated && <span className="text-border mx-2">|</span>}
                {generated && t('simbriefDialog.header.airac', { cycle: ofp.params.airac })}
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleFetch}
                disabled={fetchMutation.isPending || user === undefined}
                className="text-muted-foreground hover:text-foreground gap-2"
              >
                {fetchMutation.isPending ? <Spinner /> : <RefreshCw className="h-4 w-4" />}
                {t('simbrief.refetch')}
              </Button>
              <RecentPlansMenu
                recent={recent}
                currentId={ofp.params.request_id}
                loading={flightplan.isPending}
                onPick={handlePickRecent}
              />
            </>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-8 w-8"
              tooltip={t('common.close')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <>
          <DispatchHeader
            data={ofp}
            apiUnit={apiUnit}
            imported={imported}
            onImport={handleImport}
            onAirportClick={onClose}
          />

          <div className="flex min-h-0 flex-1 flex-col px-6 py-4">
            <Tabs defaultValue="route" className="flex min-h-0 flex-1 flex-col">
              <TabsList variant="line" className="mb-4 shrink-0">
                <TabsTrigger value="route" className="min-w-0 flex-1 gap-1.5 text-xs">
                  <Route className="h-3.5 w-3.5" />
                  <span className="truncate">{t('simbriefDialog.tabs.route')}</span>
                </TabsTrigger>
                <TabsTrigger value="fuel" className="min-w-0 flex-1 gap-1.5 text-xs">
                  <Fuel className="h-3.5 w-3.5" />
                  <span className="truncate">{t('simbriefDialog.tabs.fuelWeights')}</span>
                </TabsTrigger>
                <TabsTrigger value="performance" className="min-w-0 flex-1 gap-1.5 text-xs">
                  <Gauge className="h-3.5 w-3.5" />
                  <span className="truncate">{t('simbriefDialog.tabs.performance')}</span>
                </TabsTrigger>
                <TabsTrigger value="weather" className="min-w-0 flex-1 gap-1.5 text-xs">
                  <Cloud className="h-3.5 w-3.5" />
                  <span className="truncate">{t('simbriefDialog.tabs.weather')}</span>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="route" className="mt-0 flex min-h-0 flex-1 flex-col">
                <RouteTab data={ofp} apiUnit={apiUnit} />
              </TabsContent>
              <TabsContent value="fuel" className="mt-0 min-h-0 flex-1">
                <ScrollArea className="h-full">
                  <FuelWeightsTab data={ofp} apiUnit={apiUnit} />
                </ScrollArea>
              </TabsContent>
              <TabsContent value="performance" className="mt-0 min-h-0 flex-1">
                <ScrollArea className="h-full">
                  <PerformanceTab data={ofp} />
                </ScrollArea>
              </TabsContent>
              <TabsContent value="weather" className="mt-0 min-h-0 flex-1">
                <ScrollArea className="h-full">
                  <WeatherTab data={ofp} />
                </ScrollArea>
              </TabsContent>
            </Tabs>
          </div>

          <DialogFooter className="bg-muted/30 border-t px-6 py-3">
            <div className="flex w-full items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenPDF}
                  className="text-muted-foreground gap-2"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t('simbriefDialog.actions.openPdf')}
                </Button>
                <FmsExportMenu data={ofp} onOpenSettings={onClose} />
              </div>
              <Button variant="outline" size="sm" onClick={onClose}>
                {t('common.close')}
              </Button>
            </div>
          </DialogFooter>
        </>
      </DialogPanel>
      <NavigraphSignInDialog open={signInOpen} onOpenChange={setSignInOpen} />
    </Dialog>
  );
}
