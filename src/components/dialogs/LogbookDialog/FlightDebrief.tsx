import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Copy, Pencil, Play, Trash2, X } from 'lucide-react';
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
import { useElementWidth } from '@/hooks/useElementWidth';
import { useUnits } from '@/hooks/useUnits';
import { RATING_TEXT_CLASS, formatDateTime, formatDuration } from '@/lib/flightRecorder/format';
import { copyLandingCard } from '@/lib/flightRecorder/landingCardImage';
import { altitudeProfile } from '@/lib/flightRecorder/logbookGeo';
import { kgToLbs } from '@/lib/utils/format';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { useDeleteFlight } from '@/queries/useFlightsQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightRecorderStore } from '@/stores/flightRecorderStore';
import type { FlightDetail } from '@/types/flightRecorder';
import { AltitudeProfile } from './AltitudeProfile';
import { landingCardLabels, runwayLine, thresholdLine } from './LandingStats';
import { PerformanceSection } from './PerformanceSection';
import { RunwayTouchdown } from './RunwayTouchdown';

interface FlightDebriefProps {
  flight: FlightDetail | undefined;
  loading: boolean;
  onClose: () => void;
  onDeleted: () => void;
  onEdit: (flight: FlightDetail) => void;
}

/** One flight read back: its figures, the altitude it flew and where it touched down. */
export function FlightDebrief({ flight, loading, onClose, onDeleted, onEdit }: FlightDebriefProps) {
  const { t } = useTranslation();
  if (!flight) {
    return (
      <div className="flex h-full items-center justify-center">
        {loading ? (
          <Spinner />
        ) : (
          <p className="text-muted-foreground text-sm">{t('logbook.selectFlight')}</p>
        )}
      </div>
    );
  }
  return <DebriefBody flight={flight} onClose={onClose} onDeleted={onDeleted} onEdit={onEdit} />;
}

function DebriefBody({
  flight,
  onClose,
  onDeleted,
  onEdit,
}: Omit<FlightDebriefProps, 'flight' | 'loading'> & { flight: FlightDetail }) {
  const { t, i18n } = useTranslation();
  const units = useUnits();
  const deleteFlight = useDeleteFlight();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [drawingRef, drawingWidth] = useElementWidth<HTMLDivElement>();
  const profile = useMemo(() => altitudeProfile(flight.track), [flight.track]);

  const landing = flight.landing;
  const runway = landing?.runway ?? null;
  const fuelBurnedKg =
    flight.fuelStartKg !== null && flight.fuelEndKg !== null
      ? Math.max(0, flight.fuelStartKg - flight.fuelEndKg)
      : null;
  const unknown = t('logbook.unknownAirport');

  const replay = () => {
    useFlightRecorderStore.getState().startReplay(flight, { playing: true });
    useAppStore.getState().closeLogbook();
  };

  const copyImage = async () => {
    if (!landing) return;
    const ok = await copyLandingCard(landing, landingCardLabels(t, landing));
    if (ok) toast.success(t('logbook.imageCopied'));
    else toastError('logbook', { action: 'copy_image' }, t('logbook.imageCopyFailed'));
  };

  const figures: Array<{ label: string; value: string }> = [
    { label: t('logbook.airTime'), value: formatDuration(flight.airTimeSec) },
    { label: t('logbook.blockTime'), value: formatDuration(flight.blockTimeSec) },
    { label: t('logbook.distance'), value: units.distance(flight.distanceNm, 0) },
    { label: t('logbook.maxAltitude'), value: units.altitude(flight.maxAltFt) },
    { label: t('logbook.maxSpeed'), value: units.speed(flight.maxGroundspeedKt) },
  ];
  if (fuelBurnedKg !== null) {
    figures.push({ label: t('logbook.fuelBurned'), value: units.weight(kgToLbs(fuelBurnedKg)) });
  }
  if (flight.landingCount > 1) {
    figures.push({ label: t('logbook.landings'), value: String(flight.landingCount) });
  }
  if (landing) {
    figures.push(
      { label: t('landing.peakG'), value: `${landing.peakG.toFixed(2)} ${t('landing.gUnit')}` },
      { label: t('landing.flareLabel'), value: t(`landing.flare.${landing.flare}`) },
      { label: t('landing.float'), value: `${landing.floatSec.toFixed(1)} ${t('units.s')}` }
    );
  }

  const earlierRates = flight.landings
    .slice(0, -1)
    .map((l) => `${l.touchdownRateFpm}`)
    .join(', ');
  const bounceRates = landing?.bounceRatesFpm.map((r) => `${r}`).join(', ') ?? '';
  const runwayShownM = runway
    ? Math.max(900, Math.ceil((Math.max(0, runway.distancePastThresholdM) + 150) / 300) * 300)
    : 0;

  return (
    <ScrollArea className="h-full">
      <div className="space-y-3 py-3.5 pr-5 pl-6">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-2xl font-bold">{flight.departure?.icao ?? '----'}</span>
            <ArrowRight className="text-muted-foreground h-4 w-4 self-center" />
            <span className="font-mono text-2xl font-bold">{flight.arrival?.icao ?? '----'}</span>
            <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
              <Button size="sm" onClick={replay}>
                <Play className="h-4 w-4" />
                {t('logbook.replay')}
              </Button>
              {landing && (
                <Button size="sm" variant="outline" onClick={() => void copyImage()}>
                  <Copy className="h-4 w-4" />
                  {t('logbook.copyImage')}
                </Button>
              )}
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
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0 self-center"
              tooltip={t('logbook.allFlights')}
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-muted-foreground mt-0.5 truncate text-sm">
            {t('logbook.fromTo', {
              from: flight.departure?.name || unknown,
              to: flight.arrival?.name || unknown,
            })}
          </p>
          <p className="text-muted-foreground truncate text-sm">
            {flight.aircraft.name ?? flight.aircraft.icao ?? t('logbook.unknownAircraft')}
            {flight.aircraft.livery && `, ${flight.aircraft.livery}`}
            {`, ${formatDateTime(flight.startedAt, i18n.language)}`}
          </p>
        </div>

        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {figures.map((figure) => (
            <div key={figure.label}>
              <dt className="text-muted-foreground text-xs">{figure.label}</dt>
              <dd className="font-mono text-sm">{figure.value}</dd>
            </div>
          ))}
        </dl>

        <div ref={drawingRef} className="min-w-0 space-y-3">
          <AltitudeProfile profile={profile} width={drawingWidth} />

          {landing ? (
            <div className="space-y-1.5">
              <p className="flex flex-wrap items-baseline gap-x-2.5">
                <span
                  className={cn('font-mono text-lg font-bold', RATING_TEXT_CLASS[landing.rating])}
                >
                  {units.verticalSpeed(landing.touchdownRateFpm)}
                </span>
                <span className={RATING_TEXT_CLASS[landing.rating]}>
                  {t(`landing.rating.${landing.rating}`)}
                </span>
                <span className="text-muted-foreground text-sm">
                  {[runwayLine(t, landing), thresholdLine(t, landing)].filter(Boolean).join(', ')}
                </span>
              </p>
              {runway && (
                <RunwayTouchdown
                  width={drawingWidth}
                  lengthM={runwayShownM}
                  name={runway.runway}
                  lateral={2}
                  dotRadius={5}
                  dots={[
                    {
                      key: flight.id,
                      pastM: runway.distancePastThresholdM,
                      offsetM: runway.centerlineOffsetM,
                      rating: landing.rating,
                    },
                  ]}
                />
              )}
              {bounceRates && (
                <p className="text-muted-foreground text-xs">
                  {t('landing.bounceContacts', { rates: bounceRates })}
                </p>
              )}
              {earlierRates && (
                <p className="text-muted-foreground text-xs">
                  {t('logbook.earlierLandings', { rates: earlierRates })}
                </p>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">{t('logbook.noLanding')}</p>
          )}
        </div>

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
              onClick={() => deleteFlight.mutate(flight.id, { onSuccess: onDeleted })}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ScrollArea>
  );
}
