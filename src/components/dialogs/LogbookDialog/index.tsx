import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as VisuallyHidden from '@radix-ui/react-visually-hidden';
import {
  BookOpen,
  Crosshair,
  Download,
  History,
  Medal as MedalIcon,
  PlaneLanding,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FULL_SCREEN_DIALOG,
  FULL_SCREEN_DIALOG_HEADER,
} from '@/components/dialogs/fullScreenDialog';
import { DesktopOnly } from '@/components/remote/DesktopOnly';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogPanel, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCoverMap } from '@/hooks/useMapCover';
import type { FlightEditInput } from '@/lib/flightRecorder/flightEdit';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { useTrackFeatureOpened } from '@/queries';
import {
  useClearFlights,
  useCreateFlight,
  useExportFlightsCsv,
  useFlightDetailQuery,
  useFlightsQuery,
  useImportFlightsCsv,
  useUpdateFlight,
} from '@/queries/useFlightsQuery';
import { type LogbookTab, useAppStore } from '@/stores/appStore';
import type { FlightSummary } from '@/types/flightRecorder';
import { Achievements } from './Achievements';
import { FlightDebrief } from './FlightDebrief';
import { FlightEditDialog } from './FlightEditDialog';
import { FlightsTable } from './FlightsTable';
import { Landings } from './Landings';
import { LaunchHistory } from './LaunchHistory';
import { LogbookMap } from './LogbookMap';

const EMPTY_FLIGHTS: FlightSummary[] = [];

export default function LogbookDialog() {
  const { t } = useTranslation();
  const open = useAppStore((s) => s.logbook.open);
  useTrackFeatureOpened('logbook', open);
  useCoverMap(open);
  const tab = useAppStore((s) => s.logbook.tab);
  const flightId = useAppStore((s) => s.logbook.flightId);
  const setLogbookTab = useAppStore((s) => s.setLogbookTab);
  const setLogbookFlight = useAppStore((s) => s.setLogbookFlight);
  const closeLogbook = useAppStore((s) => s.closeLogbook);
  const openLogbook = useAppStore((s) => s.openLogbook);
  const showFlight = (id: string) => {
    setFilter('');
    openLogbook('flights', id);
  };
  const pickAirport = (icao: string) => {
    setFilter(icao);
    openLogbook('flights', null);
  };

  const { data: flights = EMPTY_FLIGHTS, isFetched } = useFlightsQuery(open);
  const clearFlights = useClearFlights();
  const createFlight = useCreateFlight();
  const updateFlight = useUpdateFlight();
  const exportCsv = useExportFlightsCsv();
  const importCsv = useImportFlightsCsv();
  // null: closed; a flight: editing it; 'new': adding one by hand.
  const [editing, setEditing] = useState<FlightSummary | 'new' | null>(null);

  const submitEdit = (input: FlightEditInput) => {
    if (editing === 'new') {
      createFlight.mutate(input, {
        onSuccess: (flight) => {
          setEditing(null);
          setLogbookFlight(flight.id);
        },
        onError: () =>
          toastError('logbook', { action: 'save_logbook_entry' }, t('logbook.saveFailed')),
      });
    } else if (editing) {
      updateFlight.mutate(
        { id: editing.id, input },
        {
          onSuccess: () => setEditing(null),
          onError: () =>
            toastError('logbook', { action: 'save_logbook_entry' }, t('logbook.saveFailed')),
        }
      );
    }
  };

  const runExport = () => {
    exportCsv.mutate(undefined, {
      onSuccess: (result) => {
        if (result) toast.success(t('logbook.exported', { count: result.count }));
      },
      onError: () => toastError('logbook', { action: 'export_logbook' }, t('logbook.exportFailed')),
    });
  };

  const runImport = () => {
    importCsv.mutate(undefined, {
      onSuccess: (result) => {
        if (result) {
          toast.success(
            t('logbook.imported', {
              imported: result.imported,
              skipped: result.skipped,
              rejected: result.rejected,
            })
          );
        }
      },
      onError: () => toastError('logbook', { action: 'import_logbook' }, t('logbook.importFailed')),
    });
  };

  const [filter, setFilter] = useState('');
  const shownFlights = useMemo(() => {
    const query = filter.trim().toUpperCase();
    if (!query) return flights;
    return flights.filter((f) =>
      [
        f.departure?.icao,
        f.departure?.name,
        f.arrival?.icao,
        f.arrival?.name,
        f.aircraft.icao,
        f.aircraft.name,
      ].some((value) => value?.toUpperCase().includes(query))
    );
  }, [flights, filter]);

  // A flight that was deleted, or is filtered out, is no longer the open one.
  const openFlightId = tab === 'flights' ? flightId : null;
  useEffect(() => {
    if (!open || !openFlightId || !isFetched) return;
    if (!shownFlights.some((f) => f.id === openFlightId)) setLogbookFlight(null);
  }, [open, openFlightId, isFetched, shownFlights, setLogbookFlight]);
  const { data: openFlight, isLoading: openFlightLoading } = useFlightDetailQuery(
    open ? openFlightId : null
  );

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && closeLogbook()}>
      <DialogPanel
        className={cn(FULL_SCREEN_DIALOG, 'z-[60] flex-col')}
        aria-describedby={undefined}
      >
        <VisuallyHidden.Root>
          <DialogTitle>{t('logbook.title')}</DialogTitle>
        </VisuallyHidden.Root>

        <div className={FULL_SCREEN_DIALOG_HEADER}>
          <div className="flex items-center gap-3">
            <BookOpen className="text-muted-foreground h-4 w-4" />
            <span className="text-sm font-medium">{t('logbook.title')}</span>
            <Tabs value={tab} onValueChange={(v) => setLogbookTab(v as LogbookTab)}>
              <TabsList className="h-8">
                <TabsTrigger value="flights" className="h-6 gap-1.5 text-xs">
                  <PlaneLanding className="h-3.5 w-3.5" />
                  {t('logbook.tabs.flights')}
                </TabsTrigger>
                <TabsTrigger value="landings" className="h-6 gap-1.5 text-xs">
                  <Crosshair className="h-3.5 w-3.5" />
                  {t('logbook.tabs.landings')}
                </TabsTrigger>
                <TabsTrigger value="achievements" className="h-6 gap-1.5 text-xs">
                  <MedalIcon className="h-3.5 w-3.5" />
                  {t('logbook.tabs.achievements')}
                </TabsTrigger>
                <TabsTrigger value="launches" className="h-6 gap-1.5 text-xs">
                  <History className="h-3.5 w-3.5" />
                  {t('logbook.tabs.launches')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="flex items-center gap-2">
            {tab === 'flights' && (
              <>
                <Input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder={t('logbook.filter')}
                  aria-label={t('logbook.filter')}
                  className="h-7 w-52"
                />
                <DesktopOnly>
                  <Button variant="ghost" size="xs" onClick={() => setEditing('new')}>
                    <Plus className="h-3.5 w-3.5" />
                    {t('logbook.addFlight')}
                  </Button>
                </DesktopOnly>
                <DesktopOnly>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={importCsv.isPending}
                    onClick={runImport}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {t('logbook.importCsv')}
                  </Button>
                </DesktopOnly>
                <DesktopOnly>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={flights.length === 0 || exportCsv.isPending}
                    onClick={runExport}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('logbook.exportCsv')}
                  </Button>
                </DesktopOnly>
              </>
            )}
            {tab === 'flights' && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <DesktopOnly>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={flights.length === 0}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('logbook.clearAll')}
                    </Button>
                  </DesktopOnly>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t('logbook.confirmClearAll')}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t('logbook.confirmClearAllHint')}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => clearFlights.mutate()}>
                      {t('common.delete')}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={closeLogbook}
              className="h-8 w-8"
              tooltip={t('common.close')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {tab === 'launches' ? (
          <div className="min-h-0 flex-1">
            <LaunchHistory />
          </div>
        ) : tab === 'achievements' ? (
          <Achievements open={open} flights={flights} onShowFlight={showFlight} />
        ) : flights.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center">
            <PlaneLanding className="text-muted-foreground/40 h-10 w-10" />
            <p className="text-muted-foreground text-sm">{t('logbook.empty')}</p>
            <p className="text-muted-foreground/60 max-w-md text-xs">{t('logbook.emptyHint')}</p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">
              <LogbookMap
                flights={tab === 'flights' ? shownFlights : flights}
                selectedId={openFlightId}
                selectedTrack={openFlight?.track ?? null}
                onSelectFlight={showFlight}
                onPickAirport={pickAirport}
              />
            </div>
            <div className="border-border/50 bg-card h-[424px] max-h-[68%] shrink-0 border-t">
              {tab === 'landings' ? (
                <Landings flights={flights} onShowFlight={showFlight} />
              ) : (
                <div className="flex h-full min-h-0">
                  <div
                    className={cn(
                      'min-w-0',
                      openFlightId ? 'border-border/50 w-[560px] shrink-0 border-r' : 'flex-1'
                    )}
                  >
                    <FlightsTable
                      flights={shownFlights}
                      selectedId={openFlightId}
                      compact={openFlightId !== null}
                      onSelect={setLogbookFlight}
                    />
                  </div>
                  {openFlightId && (
                    <div className="min-w-0 flex-1">
                      <FlightDebrief
                        flight={openFlight ?? undefined}
                        loading={openFlightLoading}
                        onClose={() => setLogbookFlight(null)}
                        onDeleted={() => setLogbookFlight(null)}
                        onEdit={setEditing}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <FlightEditDialog
          open={editing !== null}
          flight={editing === 'new' ? null : editing}
          saving={createFlight.isPending || updateFlight.isPending}
          onClose={() => setEditing(null)}
          onSubmit={submitEdit}
        />
      </DialogPanel>
    </Dialog>
  );
}
