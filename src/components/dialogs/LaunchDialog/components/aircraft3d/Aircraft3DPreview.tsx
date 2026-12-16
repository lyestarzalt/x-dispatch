import {
  type ReactNode,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Camera,
  DoorClosed,
  DoorOpen,
  Footprints,
  Lightbulb,
  LightbulbOff,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import tzlookup from 'tz-lookup';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { usePageHide } from '@/hooks/usePageHide';
import { treeBeltAt } from '@/lib/aircraftModel/treeBelt';
import {
  dialogTimeBucket,
  frameTimeBucket,
  pixelBucket,
  stepBucket,
} from '@/lib/analytics/buckets';
import { gpuModel, gpuVendor } from '@/lib/analytics/gpu';
import { sunPosition } from '@/lib/map/solar/solarPosition';
import { normalize360 } from '@/lib/utils/math';
import { trackEvent, useAircraftModel, useApronScenery, useHangarScene } from '@/queries';
import { useAppStore } from '@/stores/appStore';
import { PREVIEW_EXTRAS, useLaunchStore } from '@/stores/launchStore';
import { getHoursInTimezone } from '../SunArc';
import type { CameraPreset } from './cameraPresets';
import { cloudCover, flightInstant, isWetWeather, outsideAir } from './flightConditions';
import { createPreviewStats, medianFrameMs } from './previewStats';

/** The views offered as buttons, in the order shown; `outside` needs X-Plane's hangar. */
const VIEW_BUTTONS = ['front', 'side', 'rear', 'top', 'outside'] as const;

const FALLBACK_TIME_ZONE = 'UTC';
/** The view the preview opens on, and the one the reset button goes back to. */
const OPENING_VIEW: CameraPreset = 'quarter';

// three.js and the scene are loaded only when a pilot first asks for the 3D view.
const Aircraft3DView = lazy(() => import('./Aircraft3DView'));

interface Aircraft3DPreviewProps {
  /** The `.acf`, relative to the X-Plane folder (`Aircraft.path`). */
  acfPath: string;
  /** Livery folder name, or `Default`. */
  liveryName: string;
  /** Shown in place of the 3D view when the aircraft has none: its picture. */
  fallback: ReactNode;
}

/** The selected aircraft and livery in 3D, with its picture when there is nothing to draw. */
export function Aircraft3DPreview({ acfPath, liveryName, fallback }: Aircraft3DPreviewProps) {
  const { t } = useTranslation();
  const { data: model, isPending, isPlaceholderData } = useAircraftModel(acfPath, liveryName);
  // X-Plane's own hangar is fetched alongside the aircraft; the view waits for the answer so it
  // never builds the stand-in hangar first and swaps.
  const { data: hangar, isPending: hangarPending } = useHangarScene(true);
  const [doorOpen, setDoorOpen] = useState(false);
  const [hangarLit, setHangarLit] = useState(true);
  // The hangar stands where the flight starts, at the hour it starts: the sky outside follows.
  const startPosition = useAppStore((s) => s.startPosition);
  const airport = useAppStore((s) => s.selectedAirportData);
  const timeOfDay = useLaunchStore((s) => s.timeOfDay);
  const useRealWorldTime = useLaunchStore((s) => s.useRealWorldTime);
  const wetApron = useLaunchStore((s) => isWetWeather(s.weatherConfig));
  const clouds = useLaunchStore((s) => cloudCover(s.weatherConfig));
  // The aircraft stands on the heading of its stand or runway, so the sun is where it will be
  // out of the windscreen. With no stand chosen it faces north.
  const heading = startPosition?.heading ?? 0;
  const latitude = startPosition?.latitude ?? airport?.latitude;
  const longitude = startPosition?.longitude ?? airport?.longitude;
  // The trees outside are those of the latitude; the aircraft does not wait for the apron.
  const { data: apron } = useApronScenery(treeBeltAt(latitude ?? 45), Boolean(hangar));
  const weatherConfig = useLaunchStore((s) => s.weatherConfig);
  const air = useMemo(() => outsideAir(weatherConfig, heading), [weatherConfig, heading]);
  const [openedAtMs] = useState(() => Date.now());
  const sun = useMemo(() => {
    if (latitude === undefined || longitude === undefined) return undefined;
    const localHourNow = getHoursInTimezone(
      new Date(openedAtMs),
      tzlookup(latitude, longitude) || FALLBACK_TIME_ZONE
    );
    const atMs = flightInstant(timeOfDay, useRealWorldTime, openedAtMs, localHourNow);
    const { altitude, azimuth } = sunPosition(atMs, latitude, longitude);
    return { altitude, bearing: normalize360(azimuth - heading) };
  }, [latitude, longitude, heading, timeOfDay, useRealWorldTime, openedAtMs]);
  const [view, setView] = useState<{ preset: CameraPreset; request: number }>();
  const lookFrom = (preset: CameraPreset) => {
    // The outside view looks in through the door, so the door opens for it.
    if (preset === 'outside') setDoorOpen(true);
    setView((last) => ({ preset, request: (last?.request ?? 0) + 1 }));
  };
  // On foot the camera is the pilot's own; leaving puts it back where the preview opens.
  const [walking, setWalking] = useState(false);
  const toggleWalking = () => {
    visit.current.walked = true;
    if (walking) lookFrom(OPENING_VIEW);
    setWalking(!walking);
  };
  const toggleDoor = () => {
    // Shutting the door on a camera standing outside would leave it facing a wall.
    if (doorOpen && view?.preset === 'outside') lookFrom(OPENING_VIEW);
    setDoorOpen(!doorOpen);
  };
  const extras = useLaunchStore((s) => s.previewExtras);
  const setExtra = useLaunchStore((s) => s.setPreviewExtra);
  const highDetail = extras.includes('highDetail');
  const floorReflection = extras.includes('reflection');
  const depthOfField = extras.includes('depthOfField');
  const lightsOn = extras.includes('lights');
  const [shownModel, setShownModel] = useState<unknown>(null);

  // One visit to the 3D view, summed up when it is left: what it showed and how fast it drew.
  const [stats] = useState(() => createPreviewStats());
  const [visitOpenedAt] = useState(() => performance.now());
  const visit = useRef({
    loadMs: null as number | null,
    walked: false,
    reported: false,
  });
  const [pictureSaved, setPictureSaved] = useState(false);
  const latest = useRef({ extras, builtHangar: false, noModel: false, pictureSaved: false });
  useEffect(() => {
    latest.current = {
      extras,
      builtHangar: !hangarPending && !hangar,
      noModel: !isPending && !model,
      pictureSaved,
    };
  }, [extras, hangar, hangarPending, isPending, model, pictureSaved]);
  const reportVisit = useCallback(() => {
    const seen = visit.current;
    if (seen.reported) return;
    seen.reported = true;
    const { extras: on, builtHangar, noModel, pictureSaved: saved } = latest.current;
    const elapsedMs = performance.now() - visitOpenedAt;
    trackEvent('preview_3d_closed', {
      outcome: seen.loadMs !== null ? 'shown' : noModel ? 'no_model' : 'failed',
      hangar: builtHangar ? 'built' : 'xplane',
      load_time: stepBucket(seen.loadMs ?? elapsedMs),
      frame_time: frameTimeBucket(medianFrameMs(stats)),
      context_lost: stats.contextLost,
      high_detail: on.includes('highDetail'),
      reflection: on.includes('reflection'),
      depth_of_field: on.includes('depthOfField'),
      lights: on.includes('lights'),
      walked: seen.walked,
      picture_saved: saved,
      time_open: dialogTimeBucket(elapsedMs),
      gpu_vendor: gpuVendor(stats.renderer),
      gpu_model: gpuModel(stats.renderer),
      pixels: pixelBucket(stats.pixels),
    });
  }, [stats, visitOpenedAt]);
  useEffect(() => reportVisit, [reportVisit]);
  usePageHide(reportVisit);

  const onReady = useCallback(() => {
    visit.current.loadMs ??= performance.now() - visitOpenedAt;
    setShownModel(model ?? null);
  }, [model, visitOpenedAt]);

  // The view as a PNG, 4K on its long side, handed to the system's save dialog.
  const [picture, setPicture] = useState<{ request: number }>();
  const [takingPicture, setTakingPicture] = useState(false);
  const takePicture = () => {
    setTakingPicture(true);
    setPicture((last) => ({ request: (last?.request ?? 0) + 1 }));
  };
  const savePicture = useCallback(
    (png: Blob | null) => {
      setTakingPicture(false);
      if (!png) return;
      const name =
        acfPath
          .split(/[\\/]/)
          .pop()
          ?.replace(/\.acf$/i, '') ?? 'aircraft';
      const url = URL.createObjectURL(png);
      Object.assign(document.createElement('a'), { href: url, download: `${name}.png` }).click();
      URL.revokeObjectURL(url);
      setPictureSaved(true);
    },
    [acfPath]
  );

  if (!isPending && !model) {
    return (
      <div className="relative h-full w-full">
        {fallback}
        <p className="bg-secondary/80 text-muted-foreground absolute bottom-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate rounded-lg px-2.5 py-1.5 text-xs backdrop-blur-sm">
          {t('launcher.preview.no3d')}
        </p>
      </div>
    );
  }

  const busy = isPending || isPlaceholderData || shownModel !== model;
  const loading = (
    <div className="absolute inset-0 flex items-center justify-center">
      <Spinner className="text-primary size-6" />
    </div>
  );
  return (
    <div className="relative h-full w-full">
      {model && !hangarPending && (
        <SectionErrorBoundary name="aircraft-3d-preview">
          <Suspense fallback={loading}>
            <Aircraft3DView
              model={model}
              hangar={hangar}
              apron={apron}
              doorOpen={doorOpen}
              hangarLit={hangarLit}
              highDetail={highDetail}
              floorReflection={floorReflection}
              depthOfField={depthOfField}
              lightsOn={lightsOn}
              sun={sun}
              cloudCover={clouds}
              wetApron={wetApron}
              air={air}
              view={view}
              walking={walking}
              onReady={onReady}
              picture={picture}
              onPicture={savePicture}
              stats={stats}
            />
          </Suspense>
        </SectionErrorBoundary>
      )}
      {busy && loading}
      {!busy && (
        <div className="absolute bottom-3 left-3 flex max-w-[55%] min-w-0 gap-2">
          {hangar && (
            <Button variant="outline" size="sm" className="min-w-0" onClick={toggleDoor}>
              {doorOpen ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />}
              <span className="truncate">
                {doorOpen ? t('launcher.preview.closeDoor') : t('launcher.preview.openDoor')}
              </span>
            </Button>
          )}
          {hangar && (
            <Button
              variant="outline"
              size="sm"
              className="min-w-0"
              onClick={() => setHangarLit(!hangarLit)}
            >
              {hangarLit ? <LightbulbOff className="h-4 w-4" /> : <Lightbulb className="h-4 w-4" />}
              <span className="truncate">
                {hangarLit ? t('launcher.preview.lampsOff') : t('launcher.preview.lampsOn')}
              </span>
            </Button>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="min-w-0">
                <SlidersHorizontal className="h-4 w-4" />
                <span className="truncate">{t('launcher.preview.extras')}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="space-y-3 p-3">
              {PREVIEW_EXTRAS.map((extra) => (
                <label key={extra} className="flex cursor-pointer items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{t(`launcher.preview.${extra}`)}</span>
                    <span className="text-muted-foreground block text-xs">
                      {t(`launcher.preview.${extra}Hint`)}
                    </span>
                  </span>
                  <Switch
                    checked={extras.includes(extra)}
                    onCheckedChange={(on) => setExtra(extra, on)}
                  />
                </label>
              ))}
            </PopoverContent>
          </Popover>
        </div>
      )}
      {!busy && (
        <div className="absolute top-3 right-3 flex max-w-[calc(100%-1.5rem)] min-w-0 gap-1">
          <Button
            variant={walking ? 'default' : 'outline'}
            size="xs"
            className="min-w-0 backdrop-blur-sm"
            onClick={toggleWalking}
          >
            <Footprints className="h-3.5 w-3.5" />
            <span className="truncate">
              {walking ? t('launcher.preview.walkStop') : t('launcher.preview.walk')}
            </span>
          </Button>
          {!walking &&
            VIEW_BUTTONS.filter((preset) => preset !== 'outside' || hangar).map((preset) => (
              <Button
                key={preset}
                variant="outline"
                size="xs"
                className="min-w-0 backdrop-blur-sm"
                onClick={() => lookFrom(preset)}
              >
                <span className="truncate">{t(`launcher.preview.views.${preset}`)}</span>
              </Button>
            ))}
          <Button
            variant="outline"
            size="icon-sm"
            className="shrink-0 backdrop-blur-sm"
            aria-label={t('launcher.preview.savePicture')}
            title={t('launcher.preview.savePicture')}
            disabled={takingPicture}
            onClick={takePicture}
          >
            {takingPicture ? <Spinner className="size-3.5" /> : <Camera className="h-3.5 w-3.5" />}
          </Button>
          {!walking && (
            <Button
              variant="outline"
              size="icon-sm"
              className="shrink-0 backdrop-blur-sm"
              aria-label={t('launcher.preview.views.reset')}
              title={t('launcher.preview.views.reset')}
              onClick={() => lookFrom(OPENING_VIEW)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}
      {!busy && (
        <p className="text-muted-foreground pointer-events-none absolute bottom-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 truncate text-xs">
          {walking ? t('launcher.preview.walkHint') : t('launcher.preview.hint')}
        </p>
      )}
    </div>
  );
}
