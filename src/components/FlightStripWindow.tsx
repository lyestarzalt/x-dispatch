import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GalleryHorizontal, Lock, LockOpen, Map as MapIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { FlightStripSettingsPanel } from '@/components/FlightStripSettingsPanel';
import FlightStrip from '@/components/Map/widgets/FlightStrip';
import TaxiMiniMap from '@/components/Map/widgets/TaxiMiniMap';
import { Button } from '@/components/ui/button';
import { useFlightStripGuidance } from '@/hooks/useFlightStripGuidance';
import { useFlightStripOpacity } from '@/hooks/useFlightStripOpacity';
import { NO_WINDOW_DRAG_ATTR, useFlightStripWindowDrag } from '@/hooks/useFlightStripWindowDrag';
import { useSettingsStorageSync } from '@/hooks/useSettingsStorageSync';
import { aspectChanged } from '@/lib/flightStrip/windowFit';
import { cn } from '@/lib/utils/helpers';
import { useFlightStripWindowOptions } from '@/queries';
import { usePlaneStateStream } from '@/queries/useXPlaneWebSocket';
import { usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTaxiGuidanceStore } from '@/stores/taxiGuidanceStore';

/**
 * The scale that fits the content inside the frame, recomputed when either resizes.
 * `widthScale` is the same fit by width alone: what the strip settles at once main has
 * given the window the content's shape, and steady while the content's height changes.
 */
function useFitScale(
  frameRef: React.RefObject<HTMLDivElement | null>,
  contentRef: React.RefObject<HTMLDivElement | null>
) {
  const [scale, setScale] = useState(1);
  const [widthScale, setWidthScale] = useState(1);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const content = contentRef.current;
    if (!frame || !content) return;
    const update = () => {
      // offsetWidth ignores the transform, so this is the strip's own size.
      const { offsetWidth: w, offsetHeight: h } = content;
      if (!w || !h) return;
      setScale(Math.min(frame.clientWidth / w, frame.clientHeight / h));
      setWidthScale(frame.clientWidth / w);
    };
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    observer.observe(content);
    update();
    return () => observer.disconnect();
  }, [frameRef, contentRef]);
  return { scale, widthScale };
}

/** Padding around the strip (`p-1` on both sides), part of the window's shape. */
const FRAME_PADDING_PX = 8;

/**
 * Tells main the strip's natural size whenever its shape changes (a readout turned
 * on or off), so the window keeps the strip's proportions instead of showing bars.
 */
function useReportStripShape(contentRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    let reported: number | null = null;
    const report = () => {
      const width = content.offsetWidth + FRAME_PADDING_PX;
      const height = content.offsetHeight + FRAME_PADDING_PX;
      if (width <= FRAME_PADDING_PX || height <= FRAME_PADDING_PX) return;
      const ratio = width / height;
      if (!aspectChanged(reported, ratio)) return;
      reported = ratio;
      window.appAPI.setFlightStripContentSize({ width, height });
    };
    const observer = new ResizeObserver(report);
    observer.observe(content);
    report();
    return () => observer.disconnect();
  }, [contentRef]);
}

/**
 * Tells main where the strip's buttons are (one set at each end) whenever they move or
 * resize (window resize, Interface Zoom, the strip's scale), so main can watch the cursor
 * over them. The settings panel is one more such region while it is open (`panelOpen`
 * re-reads the refs when it comes and goes): locked, it still has to take clicks. The rects go in CSS pixels; main knows the zoom factor that turns them into
 * screen pixels. (`outerWidth / innerWidth` is not that factor: on Windows `outerWidth` is
 * physical pixels plus the invisible resize borders.)
 */
function useReportGrips(
  gripRefs: React.RefObject<HTMLDivElement | null>[],
  scale: number,
  panelOpen: boolean
) {
  const [leading, trailing, panel] = gripRefs;
  useEffect(() => {
    const grips = [leading?.current, trailing?.current, panel?.current].filter((el) => el != null);
    if (grips.length === 0) return;
    const report = () => {
      window.appAPI.setFlightStripGrip(
        grips.map((grip) => {
          const { x, y, width, height } = grip.getBoundingClientRect();
          return { x, y, width, height };
        })
      );
    };
    const observer = new ResizeObserver(report);
    for (const grip of grips) observer.observe(grip);
    observer.observe(document.documentElement);
    window.addEventListener('resize', report);
    report();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [leading, trailing, panel, scale, panelOpen]);
}

/**
 * The strip window's buttons: close, settings, lock and the taxi map. The strip carries them
 * at both ends, so they stay in reach whichever side of the screen it is stowed on (GitHub
 * #401). Close sits in the outer corner at each end, with settings beside it.
 */
function StripControls({
  gripRef,
  side,
  locked,
  taxiMap,
  onToggleTaxiMap,
  inFlight,
  settingsOpen,
  onToggleSettings,
}: {
  gripRef: React.RefObject<HTMLDivElement | null>;
  side: 'leading' | 'trailing';
  locked: boolean;
  taxiMap: boolean;
  inFlight: boolean;
  onToggleTaxiMap: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div ref={gripRef} className={cn('flex flex-col', side === 'trailing' && 'items-end')}>
      <div className={cn('flex', side === 'trailing' && 'flex-row-reverse')}>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground h-5 w-5"
          onClick={() => window.close()}
          aria-label={t('common.close')}
          tooltip={t('common.close')}
        >
          <X className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn('h-5 w-5', settingsOpen ? 'text-primary' : 'text-muted-foreground')}
          onClick={onToggleSettings}
          aria-pressed={settingsOpen}
          aria-label={t('flightStrip.settings')}
          tooltip={t('flightStrip.settings')}
        >
          <GalleryHorizontal className="h-3 w-3" />
        </Button>
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        className={cn('h-5 w-5', locked ? 'text-primary' : 'text-muted-foreground')}
        // A locked window can miss the first click, so pilots double-click; the
        // second click of a double-click would lock it again.
        onClick={(event) => {
          if (event.detail > 1) return;
          window.appAPI.toggleFlightStripLock();
        }}
        aria-pressed={locked}
        aria-label={locked ? t('flightStrip.unlock') : t('flightStrip.lock')}
        tooltip={locked ? t('flightStrip.unlock') : t('flightStrip.lock')}
      >
        {locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className={cn('h-5 w-5', taxiMap ? 'text-primary' : 'text-muted-foreground')}
        onClick={onToggleTaxiMap}
        aria-pressed={taxiMap}
        aria-label={t(inFlight ? 'settings.flightStrip.flightMap' : 'flightStrip.taxiMap')}
        tooltip={t(inFlight ? 'settings.flightStrip.flightMap' : 'flightStrip.taxiMap')}
      >
        <MapIcon className="h-3 w-3" />
      </Button>
    </div>
  );
}

/**
 * The whole renderer of the detached flight strip window. The window has no title bar:
 * unlocked, a press anywhere on the strip drags it (`useFlightStripWindowDrag`), the edges
 * resize it and the strip scales to fit.
 * Locked, main lets every click through to the simulator; main watches the cursor and
 * lets the strip's buttons alone take clicks.
 */
export function FlightStripWindow() {
  usePlaneStateStream();
  useSettingsStorageSync();
  useFlightStripOpacity(true);
  const keepMap = useSettingsStore((s) => s.flightStrip.flightMapOnTakeoff);
  const airborne = usePlaneStore((s) => s.state?.onGround === false);
  const mapOpacity = useSettingsStore((s) => s.flightStrip.taxiMapOpacity);
  useFlightStripGuidance();
  const { t } = useTranslation();
  const { locked } = useFlightStripWindowOptions();
  const frameRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const leadingGripRef = useRef<HTMLDivElement>(null);
  const trailingGripRef = useRef<HTMLDivElement>(null);
  const settingsPanelRef = useRef<HTMLDivElement>(null);
  // The settings take the place under the strip; the map comes back when they close.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toggleSettings = () => setSettingsOpen((open) => !open);
  // Map visibility follows the pilot’s toggle; its content follows the flight phase.
  const [taxiMap, setTaxiMap] = useState(false);
  // With automatic switching off, takeoff closes the panel until the pilot reopens it.
  useEffect(
    () =>
      usePlaneStore.subscribe((s, prev) => {
        if (!keepMap && s.state?.onGround === false && prev.state?.onGround === true)
          setTaxiMap(false);
      }),
    [keepMap]
  );
  const hasRoute = useTaxiGuidanceStore((s) => !!(s.departure ?? s.arrival));
  const toggleTaxiMap = () => {
    if (!taxiMap && !hasRoute && !(airborne && keepMap)) {
      toast.info(t('flightStrip.taxiMapNoRoute'));
      return;
    }
    setTaxiMap((open) => !open);
  };
  const { scale, widthScale } = useFitScale(frameRef, stripRef);
  useReportStripShape(stripRef);
  useReportGrips([leadingGripRef, trailingGripRef, settingsPanelRef], scale, settingsOpen);
  const { dragging, handlers: dragHandlers } = useFlightStripWindowDrag(!locked);

  return (
    <div className="relative h-screen w-screen overflow-hidden p-1">
      <div
        ref={frameRef}
        className={cn(
          'flex h-full w-full items-center justify-center overflow-hidden',
          // The hand says the strip can be moved from here; the buttons keep their own cursor.
          !locked && (dragging ? 'cursor-grabbing' : 'cursor-grab')
        )}
        {...dragHandlers}
      >
        <div
          ref={stripRef}
          className="shrink-0"
          style={{ transform: `scale(${scale})`, transformOrigin: 'center' }}
        >
          <FlightStrip
            detached
            onCenterPlane={() => {}}
            leadingActions={
              <StripControls
                gripRef={leadingGripRef}
                side="leading"
                locked={locked}
                taxiMap={taxiMap}
                inFlight={keepMap && airborne}
                onToggleTaxiMap={toggleTaxiMap}
                settingsOpen={settingsOpen}
                onToggleSettings={toggleSettings}
              />
            }
            actions={
              <StripControls
                gripRef={trailingGripRef}
                side="trailing"
                locked={locked}
                taxiMap={taxiMap}
                inFlight={keepMap && airborne}
                onToggleTaxiMap={toggleTaxiMap}
                settingsOpen={settingsOpen}
                onToggleSettings={toggleSettings}
              />
            }
            footer={
              settingsOpen ? (
                <div
                  ref={settingsPanelRef}
                  role="region"
                  aria-label={t('flightStrip.settings')}
                  className="bg-card border-border/50 max-h-[36rem] w-0 min-w-full cursor-auto overflow-y-auto rounded-b-xl border-t p-4"
                  // The strip is scaled to the window; the settings under it are read at their
                  // own size, so the panel undoes that scale. By width, not the live fit: the
                  // panel's height would otherwise feed back into the scale it is sized from.
                  style={{ zoom: 1 / widthScale }}
                  {...{ [NO_WINDOW_DRAG_ATTR]: '' }}
                >
                  <FlightStripSettingsPanel />
                </div>
              ) : (
                taxiMap && (
                  <div
                    role="region"
                    aria-label={t(
                      keepMap && airborne ? 'settings.flightStrip.flightMap' : 'flightStrip.taxiMap'
                    )}
                    data-strip-opacity="map"
                    className="bg-card border-border/50 h-56 w-0 min-w-full overflow-hidden rounded-b-xl border-t"
                    style={{ opacity: mapOpacity }}
                    {...{ [NO_WINDOW_DRAG_ATTR]: '' }}
                  >
                    <TaxiMiniMap scale={scale} airborne={airborne && keepMap} />
                  </div>
                )
              )
            }
          />
        </div>
      </div>
    </div>
  );
}
