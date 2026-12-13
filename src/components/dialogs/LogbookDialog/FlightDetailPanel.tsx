import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Copy, Map as MapIcon, Pencil, Play, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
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
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { useUnits } from '@/hooks/useUnits';
import { formatDateTime, formatDuration } from '@/lib/flightRecorder/format';
import { copyLandingCard } from '@/lib/flightRecorder/landingCardImage';
import { kgToLbs } from '@/lib/utils/format';
import type { Feet, NauticalMiles } from '@/lib/utils/geomath';
import { toastError } from '@/lib/utils/toastError';
import type { Knots } from '@/lib/utils/units';
import { useDeleteFlight, useFlightDetailQuery } from '@/queries/useFlightsQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightRecorderStore } from '@/stores/flightRecorderStore';
import type { FlightDetail } from '@/types/flightRecorder';
import { LandingSection } from './LandingSection';
import { landingCardLabels } from './LandingStats';
import { PerformanceSection } from './PerformanceSection';
import { TrailThumbnail } from './TrailThumbnail';

interface FlightDetailPanelProps {
  flightId: string;
  onDeleted: () => void;
  onEdit: (flight: FlightDetail) => void;
}

export function FlightDetailPanel({ flightId, onDeleted, onEdit }: FlightDetailPanelProps) {
  const { t } = useTranslation();
  const { data: flight, isLoading } = useFlightDetailQuery(flightId);

  if (isLoading || !flight) {
    return (
      <div className="flex h-full items-center justify-center">
        {isLoading ? (
          <Spinner />
        ) : (
          <p className="text-muted-foreground text-sm">{t('logbook.selectFlight')}</p>
        )}
      </div>
    );
  }

  return <FlightDetailBody flight={flight} onDeleted={onDeleted} onEdit={onEdit} />;
}

function FlightDetailBody({
  flight,
  onDeleted,
  onEdit,
}: {
  flight: FlightDetail;
  onDeleted: () => void;
  onEdit: (flight: FlightDetail) => void;
}) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const deleteFlight = useDeleteFlight();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const landing = flight.landing;
  const fuelBurned =
    flight.fuelStartKg !== null && flight.fuelEndKg !== null
      ? Math.max(0, flight.fuelStartKg - flight.fuelEndKg)
      : null;

  const airportNames = [flight.departure?.name, flight.arrival?.name].filter(Boolean).join(' → ');

  const openOnMap = (playing: boolean) => {
    useFlightRecorderStore.getState().startReplay(flight, { playing });
    useAppStore.getState().closeLogbook();
  };

  const copyImage = async () => {
    if (!landing) return;
    const ok = await copyLandingCard(landing, landingCardLabels(t, landing));
    if (ok) toast.success(t('logbook.imageCopied'));
    else toastError('logbook', { action: 'copy_image' }, t('logbook.imageCopyFailed'));
  };

  const stats: Array<{ label: string; value: string }> = [
    { label: t('logbook.blockTime'), value: formatDuration(flight.blockTimeSec) },
    { label: t('logbook.airTime'), value: formatDuration(flight.airTimeSec) },
    { label: t('logbook.distance'), value: units.distance(flight.distanceNm as NauticalMiles) },
    {
      label: t('logbook.maxAltitude'),
      value: units.altitude(flight.maxAltFt as Feet),
    },
    { label: t('logbook.maxSpeed'), value: units.speed(flight.maxGroundspeedKt as Knots) },
    {
      label: t('logbook.fuelBurned'),
      value: fuelBurned === null ? '—' : units.weight(kgToLbs(fuelBurned)),
    },
    { label: t('logbook.landings'), value: String(flight.landingCount) },
    { label: t('logbook.points'), value: flight.pointCount.toLocaleString(i18n.language) },
  ];

  return (
    <ScrollArea className="h-full">
      <div className="space-y-5 p-5">
        <div className="flex items-start gap-4">
          <TrailThumbnail
            preview={flight.preview}
            width={140}
            height={84}
            className="text-cat-sky"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-mono text-2xl font-bold">
              <span>{flight.departure?.icao ?? '----'}</span>
              <ArrowRight className="text-muted-foreground h-5 w-5" />
              <span>{flight.arrival?.icao ?? '----'}</span>
            </div>
            <p className="text-muted-foreground truncate text-sm">
              {airportNames || t('logbook.unknownAirport')}
            </p>
            <p className="mt-1 text-sm">
              {flight.aircraft.name ?? flight.aircraft.icao ?? t('logbook.unknownAircraft')}
              {flight.aircraft.livery && (
                <span className="text-muted-foreground">, {flight.aircraft.livery}</span>
              )}
            </p>
            <p className="text-muted-foreground/70 text-xs">
              {formatDateTime(flight.startedAt, i18n.language)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => openOnMap(false)}>
            <MapIcon className="h-4 w-4" />
            {t('logbook.showOnMap')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => openOnMap(true)}>
            <Play className="h-4 w-4" />
            {t('logbook.replay')}
          </Button>
          {landing && (
            <Button size="sm" variant="outline" onClick={() => void copyImage()}>
              <Copy className="h-4 w-4" />
              {t('logbook.copyImage')}
            </Button>
          )}
          <div className="flex-1" />
          {flight.status !== 'active' && (
            <DesktopOnly>
              <Button size="sm" variant="ghost" onClick={() => onEdit(flight)}>
                <Pencil className="h-4 w-4" />
                {t('common.edit')}
              </Button>
            </DesktopOnly>
          )}
          <DesktopOnly>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4" />
              {t('logbook.delete')}
            </Button>
          </DesktopOnly>
        </div>

        <dl className="border-border/50 bg-card/60 grid grid-cols-4 gap-x-4 gap-y-3 rounded-lg border p-4">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0">
              <dt className="xp-label truncate">{stat.label}</dt>
              <dd className="truncate font-mono text-sm">{stat.value}</dd>
            </div>
          ))}
        </dl>

        <LandingSection flight={flight} />

        {flight.performance && (
          <PerformanceSection performance={flight.performance} aircraft={flight.aircraft} />
        )}
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('logbook.confirmDelete')}</AlertDialogTitle>
            <AlertDialogDescription>{t('logbook.confirmDeleteHint')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                deleteFlight.mutate(flight.id, { onSuccess: onDeleted });
              }}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ScrollArea>
  );
}
