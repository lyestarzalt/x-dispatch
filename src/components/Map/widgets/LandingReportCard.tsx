import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, Copy, Crosshair, PlaneLanding, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { toast } from 'sonner';
import {
  LandingStats,
  landingCardLabels,
  runwayLine,
  thresholdLine,
} from '@/components/dialogs/LogbookDialog/LandingStats';
import { RateScale } from '@/components/flightRecorder/RateScale';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUnits } from '@/hooks/useUnits';
import { prepareFlyAgain } from '@/lib/flightRecorder/flyAgain';
import { RATING_TEXT_CLASS } from '@/lib/flightRecorder/format';
import { copyLandingCard } from '@/lib/flightRecorder/landingCardImage';
import { landingHistory } from '@/lib/flightRecorder/landingHistory';
import { cardSpring, exitEase } from '@/lib/motionPresets';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import { useFlightsQuery } from '@/queries/useFlightsQuery';
import { useAppStore } from '@/stores/appStore';
import { useFlightRecorderStore } from '@/stores/flightRecorderStore';
import { useMapStore } from '@/stores/mapStore';
import { useDragPosition } from '../hooks/useDragPosition';

/** After this long the card folds to a pill; the pilot is still rolling out, so it does not go away. */
const AUTO_FOLD_MS = 45_000;
const COUNT_UP_S = 0.8;

interface LandingReportCardProps {
  onShowOnMap: (lat: number, lon: number) => void;
}

/**
 * Slides in after touchdown with the numbers pilots argue about, folds to a pill
 * showing the rate, and stays until dismissed or the next flight starts.
 */
export default function LandingReportCard({ onShowOnMap }: LandingReportCardProps) {
  const { t } = useTranslation();
  const landing = useFlightRecorderStore((s) => s.landing);
  const dismiss = useFlightRecorderStore((s) => s.dismissLanding);
  const [hovered, setHovered] = useState(false);
  // Both hold the `shownAt` of the landing they apply to, so a new landing opens in full.
  const [foldedAt, setFoldedAt] = useState<number | null>(null);
  const [reopenedAt, setReopenedAt] = useState<number | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const units = useUnits();
  const { data: flights } = useFlightsQuery(landing !== null);
  const cardPosition = useMapStore((s) => s.landingCardPosition);
  const setCardPosition = useMapStore((s) => s.setLandingCardPosition);
  const reducedMotion = useReducedMotion();
  const fpmRef = useRef<HTMLSpanElement>(null);
  const { stripRef, position, handleMouseDown, handleDoubleClick } = useDragPosition(
    cardPosition,
    setCardPosition
  );

  const shownAt = landing?.shownAt;
  const folded = shownAt !== undefined && foldedAt === shownAt;
  const reopened = shownAt !== undefined && reopenedAt === shownAt;

  // Folds once, unless the pilot is reading it; a card opened again by hand stays open.
  useEffect(() => {
    if (shownAt === undefined || hovered || folded || reopened) return;
    const remaining = Math.max(0, shownAt + AUTO_FOLD_MS - Date.now());
    const timer = setTimeout(() => setFoldedAt(shownAt), remaining);
    return () => clearTimeout(timer);
  }, [shownAt, hovered, folded, reopened]);

  // Count-up writes to the DOM node directly so no React render runs per frame.
  const fpm = landing?.report.touchdownRateFpm;
  useEffect(() => {
    const el = fpmRef.current;
    if (!el || fpm === undefined || reducedMotion) return;
    const controls = animate(0, fpm, {
      duration: COUNT_UP_S,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        el.textContent = String(Math.round(v));
      },
    });
    return () => controls.stop();
  }, [shownAt, fpm, reducedMotion, folded]);

  const report = landing?.report;
  const threshold = report ? thresholdLine(t, report) : null;
  const isDefault = position === null;

  const history = useMemo(
    () =>
      landing && flights
        ? landingHistory(flights, {
            flightId: landing.flightId,
            icao: landing.report.runway?.icao ?? null,
            touchdownRateFpm: landing.report.touchdownRateFpm,
          })
        : null,
    [landing, flights]
  );
  const best =
    history && history.bestAtAirportFpm !== null && report?.runway
      ? {
          label: t(history.isBestAtAirport ? 'landing.newBestAt' : 'landing.bestAt', {
            icao: report.runway.icao,
          }),
          value: units.verticalSpeed(history.bestAtAirportFpm),
        }
      : null;
  const average =
    history && history.recentAverageFpm !== null
      ? {
          label: t('landing.recentAverage', { count: history.recentCount }),
          value: units.verticalSpeed(history.recentAverageFpm),
        }
      : null;

  const expand = () => {
    if (shownAt === undefined) return;
    setReopenedAt(shownAt);
    setFoldedAt(null);
  };

  const flyAgain = async () => {
    const runway = report?.runway;
    if (!runway || shownAt === undefined || settingUp) return;
    setSettingUp(true);
    try {
      const result = await prepareFlyAgain(runway.icao, runway.runway);
      if (result === 'ready') {
        // The Launch dialog is open now; the card steps aside.
        setFoldedAt(shownAt);
      } else {
        toastError(
          'landing_report',
          { action: 'fly_again' },
          t('landing.flyAgainFailed', { icao: runway.icao, runway: runway.runway })
        );
      }
    } finally {
      setSettingUp(false);
    }
  };

  const openInLogbook = () => {
    if (landing) useAppStore.getState().openLogbook('flights', landing.flightId);
  };

  const copyImage = async () => {
    if (!report) return;
    const ok = await copyLandingCard(report, landingCardLabels(t, report));
    if (ok) toast.success(t('logbook.imageCopied'));
    else toastError('landing_report', { action: 'copy_image' }, t('logbook.imageCopyFailed'));
  };

  return (
    <AnimatePresence>
      {landing && report && (
        <motion.div
          key={landing.shownAt}
          ref={stripRef}
          role="status"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onMouseDown={handleMouseDown}
          onDoubleClick={handleDoubleClick}
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98, transition: exitEase }}
          transition={cardSpring}
          className={cn(
            'border-border/50 bg-card/90 z-20 cursor-grab rounded-lg border backdrop-blur-xl select-none active:cursor-grabbing',
            !folded && 'w-[400px]',
            isDefault ? 'absolute right-4 bottom-4' : 'fixed'
          )}
          style={!isDefault ? { left: position.x, top: position.y } : undefined}
        >
          {folded ? (
            <div className="flex items-center gap-1 py-1 pr-1 pl-3">
              <button
                type="button"
                onClick={expand}
                aria-label={t('landing.expand')}
                className="focus-visible:ring-ring flex cursor-pointer items-center gap-2 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
              >
                <PlaneLanding className={cn('h-4 w-4', RATING_TEXT_CLASS[report.rating])} />
                <span
                  className={cn('font-mono text-sm font-bold', RATING_TEXT_CLASS[report.rating])}
                >
                  {report.touchdownRateFpm}
                </span>
                <span className="text-muted-foreground text-xs">{t('units.fpm')}</span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={dismiss}
                tooltip={t('landing.dismiss')}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 px-4 pt-3">
                <PlaneLanding className={cn('h-4 w-4', RATING_TEXT_CLASS[report.rating])} />
                <span className="text-muted-foreground text-xs tracking-wider uppercase">
                  {t('landing.title')}
                </span>
                <span className="text-muted-foreground/70 min-w-0 flex-1 truncate text-xs">
                  {runwayLine(t, report)}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-mr-2"
                  onClick={dismiss}
                  tooltip={t('landing.dismiss')}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="px-4 pt-2">
                <div className="flex items-baseline gap-2">
                  <span
                    ref={fpmRef}
                    className={cn(
                      'font-mono text-5xl leading-none font-black',
                      RATING_TEXT_CLASS[report.rating]
                    )}
                  >
                    {reducedMotion ? report.touchdownRateFpm : 0}
                  </span>
                  <span className="text-muted-foreground text-sm">{t('units.fpm')}</span>
                  <Badge
                    variant="outline"
                    className={cn('ml-auto border-current', RATING_TEXT_CLASS[report.rating])}
                  >
                    {t(`landing.rating.${report.rating}`)}
                  </Badge>
                </div>
                {threshold && <p className="text-muted-foreground mt-1.5 text-xs">{threshold}</p>}
                {(best || average) && (
                  <dl className="text-muted-foreground mt-1 flex min-w-0 justify-between gap-3 text-xs">
                    {[best, average].map(
                      (line) =>
                        line && (
                          <div key={line.label} className="flex min-w-0 items-baseline gap-1.5">
                            <dt className="min-w-0 truncate">{line.label}</dt>
                            <dd className="text-foreground shrink-0 font-mono">{line.value}</dd>
                          </div>
                        )
                    )}
                  </dl>
                )}
                <RateScale
                  touchdownRateFpm={report.touchdownRateFpm}
                  rating={report.rating}
                  compact
                  className="mt-3"
                />
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...cardSpring, delay: 0.2 }}
                >
                  <LandingStats report={report} className="mt-4" columns={3} />
                </motion.div>
              </div>

              <div className="border-border/50 mt-3 flex items-center gap-1 border-t px-2 py-1.5">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => onShowOnMap(report.lat, report.lon)}
                  tooltip={t('landing.showOnMap')}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => void copyImage()}
                  tooltip={t('logbook.copyImage')}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <div className="flex-1" />
                <Button size="sm" variant="ghost" onClick={openInLogbook}>
                  <BookOpen className="h-3.5 w-3.5" />
                  {t('logbook.title')}
                </Button>
                {report.runway && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={settingUp}
                    onClick={() => void flyAgain()}
                    tooltip={t('landing.flyAgainTooltip')}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('landing.flyAgain')}
                  </Button>
                )}
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
