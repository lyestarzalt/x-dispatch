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
  Armchair,
  AudioLines,
  Camera,
  Clapperboard,
  DoorClosed,
  DoorOpen,
  Footprints,
  Lightbulb,
  LightbulbOff,
  Maximize2,
  Minimize2,
  PlaneTakeoff,
  Rotate3d,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Square,
  Warehouse,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import tzlookup from 'tz-lookup';
import { type WidgetPosition, useDragPosition } from '@/components/Map/hooks/useDragPosition';
import { SectionErrorBoundary } from '@/components/SectionErrorBoundary';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useKeyCaps } from '@/hooks/useKeyCaps';
import { usePageHide } from '@/hooks/usePageHide';
import { useUnits } from '@/hooks/useUnits';
import { addonPartLabel, addonPartSwitches, hiddenParts } from '@/lib/aircraftModel/addonParts';
import { paintFits } from '@/lib/aircraftModel/liveryPaint';
import {
  CONTROLS_AT_REST,
  type ControlShares,
  MOVING_CONTROLS,
  type MovingControl,
} from '@/lib/aircraftModel/movingParts';
import { treeBeltAt } from '@/lib/aircraftModel/treeBelt';
import {
  dialogTimeBucket,
  frameTimeBucket,
  pixelBucket,
  stepBucket,
} from '@/lib/analytics/buckets';
import { gpuModel, gpuVendor } from '@/lib/analytics/gpu';
import { moonPosition, sunPosition } from '@/lib/map/solar/solarPosition';
import { loadedBalance, tankCapacities } from '@/lib/performance';
import { type PictureSubject, pictureFileName, pictureText } from '@/lib/pictures/pictureFile';
import { addPngText } from '@/lib/pictures/pngText';
import { errorMessage } from '@/lib/utils/errors';
import { cn } from '@/lib/utils/helpers';
import logger from '@/lib/utils/loggerRenderer';
import { normalize360 } from '@/lib/utils/math';
import {
  trackEvent,
  useAircraftInterior,
  useAircraftModel,
  useApronScenery,
  useHangarScene,
  useLiveryPaint,
  usePrefetchLiveryPaint,
} from '@/queries';
import { useAppStore } from '@/stores/appStore';
import { PREVIEW_EXTRAS, useLaunchStore } from '@/stores/launchStore';
import type { AircraftModel } from '@/types/aircraftModel';
import type { Degrees, Milliseconds } from '@/types/units';
import { getHoursInTimezone } from '../SunArc';
import type { TourProgress } from './Aircraft3DView';
import { BalanceCard } from './BalanceCard';
import type { BalanceLabels } from './BalanceOverlay';
import { PreviewLoading } from './PreviewLoading';
import { PreviewToolButton } from './PreviewToolButton';
import { TourSubtitle } from './TourSubtitle';
import type { BalanceMarks } from './balanceMarks';
import {
  type CameraPreset,
  LENS_RANGE,
  NATURAL_LENS,
  openingView,
  roomInHall,
} from './cameraPresets';
import { filmBarPx, filmSet } from './cinematicTour';
import { entryTimeline } from './entryTiming';
import {
  cloudCover,
  flightInstant,
  isWetWeather,
  outsideAir,
  visibility,
} from './flightConditions';
import { hallFor } from './keptScene';
import { PICTURE_LONG_SIDE_PX, PICTURE_SIZES, type PictureSize } from './pixelBudget';
import { createPreviewStats, medianFrameMs } from './previewStats';
import { type TourScript, tourScriptFor } from './tourScripts';
import { type TourVoice, hushVoice, loadTourVoice } from './tourVoice';
import {
  TRACE_LONG_SIDE_PX,
  TRACE_QUALITIES,
  TRACE_SIZES,
  type TraceChoice,
  type TraceProgress,
  type TraceQuality,
  type TraceReading,
  type TraceSize,
  canTracePictures,
  traceEstimate,
  traceTimeLeft,
  tracedPictureSize,
} from './traceSupport';
import { WALK_KEY_CODES } from './walkSpace';

/** The views offered as buttons, in the order shown; `outside` needs X-Plane's hangar. */
const VIEW_BUTTONS = ['front', 'side', 'rear', 'top', 'outside'] as const;

/** The preview's two toolbars: one small bar each, icons only but the tour, out of the picture. */
const TOOLBAR_CLASS =
  'bg-popover/80 border-border flex min-w-0 items-center gap-0.5 rounded-lg border p-0.5 backdrop-blur-sm';

const FALLBACK_TIME_ZONE = 'UTC';
/** The view inside the hall: the one the preview opens on when the hall has room for it. */
const INSIDE_VIEW: CameraPreset = 'quarter';

// three.js and the scene are loaded only when a pilot first asks for the 3D view.
const Aircraft3DView = lazy(() => import('./Aircraft3DView'));
/**
 * The parts of opening the view its bar counts: the hangar read, the aircraft read, the aircraft
 * built, the scenery outside placed, the light settled.
 */
const OPENING_STEPS = 5;
/** The picture is shown after this long from the aircraft being built, settled or not. */
const SETTLE_WAIT_MS: Milliseconds = 15_000;

interface Aircraft3DPreviewProps {
  /** The `.acf`, relative to the X-Plane folder (`Aircraft.path`). */
  acfPath: string;
  /** Livery folder name, or `Default`. */
  liveryName: string;
  /** The aircraft's ICAO type and name, for the name of a saved picture and the text kept in it. */
  aircraftCode: string;
  aircraftName: string;
  /** Shown in place of the 3D view when the aircraft has none: its picture. */
  fallback: ReactNode;
  /** Told when a tour starts and ends, so what lies over the view can make way for the film. */
  onTouring?: (touring: boolean) => void;
  /** Opened from the picture's Tour button: the tour starts once the aircraft is drawn. */
  tourOnOpen?: boolean;
  /** The liveries one step either side of this one, read ahead so that stepping shows at once. */
  nearbyLiveries?: string[];
}

/** The selected aircraft and livery in 3D, with its picture when there is nothing to draw. */
export function Aircraft3DPreview({
  acfPath,
  liveryName,
  aircraftCode,
  aircraftName,
  fallback,
  onTouring,
  tourOnOpen = false,
  nearbyLiveries = [],
}: Aircraft3DPreviewProps) {
  const { t } = useTranslation();
  // High detail also asks for the aircraft's textures at their full size.
  const fullTextures = useLaunchStore((s) => s.previewExtras.includes('highDetail'));
  // The livery the model was read with. Another one is laid over it as paint, and the model is
  // read again only for a livery whose paint cannot be (see `paintFits`).
  const [readWith, setReadWith] = useState({ acfPath, livery: liveryName, fullTextures });
  const sameModel = readWith.acfPath === acfPath && readWith.fullTextures === fullTextures;
  if (!sameModel) setReadWith({ acfPath, livery: liveryName, fullTextures });
  const readLivery = sameModel ? readWith.livery : liveryName;
  const {
    data: model,
    isPending,
    isPlaceholderData,
  } = useAircraftModel(acfPath, readLivery, fullTextures);
  // X-Plane's own hangar is fetched alongside the aircraft; the view waits for the answer so it
  // never builds the stand-in hangar first and swaps.
  const { data: hangar, isPending: hangarPending } = useHangarScene(true);
  // The hangar at the size this aircraft needs to be seen whole in (see `hallFor`).
  const hall = useMemo(
    () => (hangar && model ? hallFor(hangar, model) : (hangar ?? null)),
    [hangar, model]
  );
  const [doorOpen, setDoorOpen] = useState(false);
  // The aircraft put out on the ramp in front of the hangar, or kept in the hall.
  const [rampWanted, setRampWanted] = useState(false);
  const [hangarLit, setHangarLit] = useState(true);
  // The hangar stands where the flight starts, at the hour it starts: the sky outside follows.
  const startPosition = useAppStore((s) => s.startPosition);
  const airport = useAppStore((s) => s.selectedAirportData);
  const timeOfDay = useLaunchStore((s) => s.timeOfDay);
  const useRealWorldTime = useLaunchStore((s) => s.useRealWorldTime);
  const wetApron = useLaunchStore((s) => isWetWeather(s.weatherConfig));
  const clouds = useLaunchStore((s) => cloudCover(s.weatherConfig));
  const sight = useLaunchStore((s) => visibility(s.weatherConfig));
  // The aircraft stands on the heading of its stand or runway, so the sun is where it will be
  // out of the windscreen. With no stand chosen it faces north.
  const heading = startPosition?.heading ?? 0;
  const latitude = startPosition?.latitude ?? airport?.latitude;
  const longitude = startPosition?.longitude ?? airport?.longitude;
  // The trees outside are those of the latitude; the aircraft does not wait for the apron.
  const { data: apron, isFetched: apronAnswered } = useApronScenery(
    treeBeltAt(latitude ?? 45),
    // Asked for alongside the hangar it stands round, and not once that has arrived.
    hangarPending || Boolean(hangar)
  );
  const weatherConfig = useLaunchStore((s) => s.weatherConfig);
  const air = useMemo(() => outsideAir(weatherConfig, heading), [weatherConfig, heading]);
  const [openedAtMs] = useState(() => Date.now());
  const sunAndMoon = useMemo(() => {
    if (latitude === undefined || longitude === undefined) return undefined;
    const localHourNow = getHoursInTimezone(
      new Date(openedAtMs),
      tzlookup(latitude, longitude) || FALLBACK_TIME_ZONE
    );
    const atMs = flightInstant(timeOfDay, useRealWorldTime, openedAtMs, localHourNow);
    const place = ({ altitude, azimuth }: { altitude: number; azimuth: number }) => ({
      altitude,
      bearing: normalize360(azimuth - heading),
    });
    return {
      sun: place(sunPosition(atMs, latitude, longitude)),
      moon: place(moonPosition(atMs, latitude, longitude)),
    };
  }, [latitude, longitude, heading, timeOfDay, useRealWorldTime, openedAtMs]);
  const [view, setView] = useState<{ preset: CameraPreset; request: number }>();
  const lookFrom = (preset: CameraPreset) => {
    // The outside view looks in through the door, so the door opens for it.
    if (preset === 'outside') setDoorOpen(true);
    setView((last) => ({ preset, request: (last?.request ?? 0) + 1 }));
  };
  // The view this aircraft is first shown from, and the one the reset button goes back to: an
  // airliner too big for the hall to be seen whole in is shown from out on the apron.
  const opening = useMemo(() => {
    if (!model || !hall) return INSIDE_VIEW;
    const [minX, , minZ] = model.boundsMin;
    const [maxX, , maxZ] = model.boundsMax;
    const { boundsMin, boundsMax } = hall.structure;
    const room = roomInHall(boundsMax[0] - boundsMin[0], boundsMax[2] - boundsMin[2]);
    return openingView(Math.max(maxX - minX, maxZ - minZ), room);
  }, [model, hall]);
  // The lens set by hand; none, and the view picks the one that keeps the aircraft whole.
  const [lens, setLens] = useState<Degrees>();
  // On foot the camera is the pilot's own; leaving puts it back where the preview opens.
  const [walking, setWalking] = useState(false);
  const [seated, setSeated] = useState(false);
  // The cockpit and cabin are shown unless the pilot hides them; they are read once the outside
  // is drawn (see `interiorDue`).
  const [insideWanted, setInsideWanted] = useState(true);
  const toggleWalking = () => {
    visit.current.walked = true;
    if (walking || seated) lookFrom(opening);
    setSeated(false);
    setWalking(!walking);
  };
  // Seated: the camera is the pilot's head, once the cockpit is there to sit in.
  const toggleSeated = () => {
    if (seated) lookFrom(opening);
    else setInsideWanted(true);
    setWalking(false);
    setSeated(!seated);
  };
  // The cockpit cannot be sat in once it is no longer drawn.
  const showInside = (shown: boolean) => {
    if (!shown && seated) toggleSeated();
    setInsideWanted(shown);
  };
  const toggleDoor = () => {
    // Shutting the door on a camera standing outside would leave it facing a wall.
    if (doorOpen && view?.preset === 'outside') lookFrom(INSIDE_VIEW);
    setDoorOpen(!doorOpen);
  };
  const extras = useLaunchStore((s) => s.previewExtras);
  const setExtra = useLaunchStore((s) => s.setPreviewExtra);
  const highDetail = extras.includes('highDetail');
  const floorReflection = extras.includes('reflection');
  const depthOfField = extras.includes('depthOfField');
  const lightsOn = extras.includes('lights');
  const [shownModel, setShownModel] = useState<unknown>(null);
  // The aircraft whose whole picture is in place: scenery outside, light settled (or given up on).
  const [settledModel, setSettledModel] = useState<unknown>(null);
  const [sceneryBuilt, setSceneryBuilt] = useState(false);

  // One visit to the 3D view, summed up when it is left: what it showed and how fast it drew.
  const [stats] = useState(() => createPreviewStats());
  const [visitOpenedAt] = useState(() => {
    entryTimeline.start();
    return performance.now();
  });
  // When each of the three arrived from the main process, for the developer panel's timings.
  useEffect(() => {
    if (model) entryTimeline.mark('aircraftFiles', { readMs: model.readMs });
  }, [model]);
  useEffect(() => {
    if (hangar) entryTimeline.mark('hangarFiles', { readMs: hangar.readMs });
  }, [hangar]);
  useEffect(() => {
    if (apron) entryTimeline.mark('apronFiles', { readMs: apron.readMs });
  }, [apron]);
  const visit = useRef({
    loadMs: null as number | null,
    walked: false,
    reported: false,
  });
  const [pictureSaved, setPictureSaved] = useState(false);
  const [canTrace, setCanTrace] = useState(false);
  useEffect(() => {
    let asked = true;
    void canTracePictures().then((can) => asked && setCanTrace(can));
    return () => {
      asked = false;
    };
  }, []);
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

  // Another aircraft goes to its own opening view; another livery of the same one stays put.
  // Kept out of `onReady`, whose identity the view builds the aircraft by.
  const openedFor = useRef<string | null>(null);
  const goToOpening = useRef(() => {});
  const tourWhenReady = useRef(() => {});
  useEffect(() => {
    goToOpening.current = () => {
      if (openedFor.current === acfPath) return;
      openedFor.current = acfPath;
      if (opening !== INSIDE_VIEW || view?.preset === 'outside') lookFrom(opening);
    };
  });
  const noteSettled = useCallback(() => setSettledModel(model ?? null), [model]);
  const noteSceneryBuilt = useCallback(() => setSceneryBuilt(true), []);
  // A picture that never settles is shown all the same.
  useEffect(() => {
    if (!model || shownModel !== model || settledModel === model) return;
    const timer = setTimeout(() => setSettledModel(model), SETTLE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [model, shownModel, settledModel]);
  const onReady = useCallback(() => {
    visit.current.loadMs ??= performance.now() - visitOpenedAt;
    setShownModel(model ?? null);
    goToOpening.current();
    tourWhenReady.current();
  }, [model, visitOpenedAt]);

  // The view as a PNG of the size chosen, handed to the system's save dialog.
  const [picture, setPicture] = useState<{
    request: number;
    size: PictureSize;
    traced?: TraceChoice;
    calledOff?: AbortSignal;
  }>();
  const [takingPicture, setTakingPicture] = useState(false);
  // A picture takes a while, a traced one a long while: how far along it is, and the means to
  // call it off.
  const [tracing, setTracing] = useState<TraceProgress | null>(null);
  const callOff = useRef<AbortController | null>(null);
  // How far each moving part of the aircraft is out; a new aircraft starts as it rests.
  const [parts, setParts] = useState<ControlShares>(CONTROLS_AT_REST);
  const [movingControls, setMovingControls] = useState<MovingControl[]>([]);
  const [partsShown, setPartsShown] = useState(false);
  const [partsPlace, setPartsPlace] = useState<WidgetPosition>(null);
  const {
    stripRef: partsCard,
    position: partsAt,
    handleMouseDown: dragParts,
    handleDoubleClick: homeParts,
  } = useDragPosition(partsPlace, setPartsPlace);
  // The view over the whole window below the title bar, until asked back or Escape is pressed (which would
  // otherwise close the dialog under it).
  const [expanded, setExpanded] = useState(false);
  // The tour: asked for with a new request, called off with null. The cards and buttons stay
  // hidden until it has handed the camera back, and the picture is cropped to a film's shape.
  const [tour, setTour] = useState<{
    request: number;
    script: TourScript | null;
    voice: TourVoice | null;
  } | null>(null);
  // Its narration, loaded as it starts so each cut can wait for its line: undefined while loading.
  const [tourVoice, setTourVoice] = useState<TourVoice | null | undefined>(null);
  const voiceAsked = useRef(0);
  const [touring, setTouring] = useState(false);
  const keyCapOf = useKeyCaps();
  // What the film's black picture waits for: the warm-up before it rolls, the pilot's own hangar
  // after it. Shown as the loading screen, so no half-set picture is seen.
  const [tourProgress, setTourProgress] = useState<TourProgress | null>(null);
  // The film is over and the picture black: the pilot's door, lights and ramp are set again
  // under it, while the film's bars and button stay until the picture is back.
  const [wrapped, setWrapped] = useState(false);
  const wrapTour = useCallback(() => setWrapped(true), []);
  useEffect(() => onTouring?.(touring), [touring, onTouring]);
  const [letterbox, setLetterbox] = useState(0);
  // The line the narrator is speaking, shown as a subtitle in the film's bottom bar.
  const [spokenLine, setSpokenLine] = useState<string | null>(null);
  // A tour films the cockpit through its windscreen, so it waits for the cockpit and cabin to be
  // read, and leaves them as the pilot had them once it is over.
  const [tourAsked, setTourAsked] = useState(false);
  const insideBefore = useRef(false);
  // Laminar's own aircraft have a narrated film; the Tour button carries a mark for it.
  const narrated = Boolean(tourScriptFor(acfPath)?.voice);
  const startTour = () => {
    insideBefore.current = insideWanted;
    setInsideWanted(true);
    setTourAsked(true);
    setTouring(true);
    setWrapped(false);
    setTourProgress({ stage: 'preparing', share: 0 });
    const asked = ++voiceAsked.current;
    setTourVoice(undefined);
    void loadTourVoice(tourScriptFor(acfPath)).then((voice) => {
      if (voiceAsked.current === asked) setTourVoice(voice);
    });
  };
  // Asked for from the picture: the first time the aircraft is ready, and only then.
  const tourPending = useRef(tourOnOpen);
  useEffect(() => {
    tourWhenReady.current = () => {
      if (!tourPending.current) return;
      tourPending.current = false;
      startTour();
    };
  });
  const stopTour = useCallback(() => {
    // Not begun yet: nothing to hand back.
    if (tourAsked) {
      setTourAsked(false);
      setTouring(false);
      setInsideWanted(insideBefore.current);
    }
    setTour(null);
    setSpokenLine(null);
    setLetterbox(0);
  }, [tourAsked]);
  const tourOver = useCallback(() => {
    setTourProgress(null);
    setTour(null);
    setSpokenLine(null);
    setTouring(false);
    setLetterbox(0);
    setInsideWanted(insideBefore.current);
  }, []);
  useEffect(() => {
    if (!expanded && !touring) return;
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (touring) stopTour();
      else setExpanded(false);
    };
    window.addEventListener('keydown', back, true);
    return () => window.removeEventListener('keydown', back, true);
  }, [expanded, touring, stopTour]);
  const [partsOf, setPartsOf] = useState(model);
  if (partsOf !== model) {
    setPartsOf(model);
    setParts(CONTROLS_AT_REST);
    setMovingControls([]);
    setSeated(false);
    // A tour still waiting for the last aircraft's cabin is not begun on this one.
    if (tourAsked) {
      setTourAsked(false);
      setTouring(false);
      setLetterbox(0);
    }
  }
  // The cockpit and cabin are larger than the outside, so they are read once the outside is
  // drawn: the aircraft appears first, and never two aircraft's models are read at once. Read
  // whether shown or not, so the switch, the seat and the tour never wait for them.
  const interiorDue = Boolean(model) && shownModel === model && !isPlaceholderData;
  const {
    data: interior,
    isFetching: interiorLoading,
    isError: interiorFailed,
  } = useAircraftInterior(acfPath, readLivery, fullTextures, interiorDue);
  // What the shown models hold, and what they looked for and never found: another livery that
  // has one of those can only be shown by reading the model again with it (see `paintFits`).
  const shownTextures = useMemo(() => {
    const shown = [model, interior].filter((m): m is AircraftModel => Boolean(m));
    return {
      textures: Object.assign({}, ...shown.map((m) => m.textures)) as AircraftModel['textures'],
      missing: shown.flatMap((m) => m.missingTextures ?? []),
    };
  }, [model, interior]);
  // The parts an add-on hides by a dataref of its own: hidden as the pilot switched them, and as
  // the add-on starts a flight for the rest (see `addonParts`).
  const partChoices = useLaunchStore((s) => s.previewHiddenParts[acfPath]);
  const setPartHidden = useLaunchStore((s) => s.setPreviewPartHidden);
  const partSwitches = useMemo(() => addonPartSwitches([model, interior]), [model, interior]);
  const partsHidden = useMemo(
    () => hiddenParts(partSwitches, partChoices),
    [partSwitches, partChoices]
  );
  const textureKeys = useMemo(
    () =>
      isPlaceholderData
        ? []
        : [...new Set([...Object.keys(shownTextures.textures), ...shownTextures.missing])].sort(),
    [shownTextures, isPlaceholderData]
  );
  const {
    data: painted,
    isPlaceholderData: oldPaint,
    isFetching: painting,
    isError: paintFailed,
  } = useLiveryPaint(acfPath, readLivery, liveryName, fullTextures, textureKeys);
  const repainted = liveryName !== readLivery;
  const fits =
    painted && model ? paintFits(shownTextures.textures, painted, shownTextures.missing) : false;
  // No answer, objects of its own or a surface that changes: the model is read with the livery.
  if (repainted && (paintFailed || (painted !== undefined && !oldPaint && !fits))) {
    setReadWith({ acfPath, livery: liveryName, fullTextures });
  }
  const paint = repainted && painted && !painted.reload && fits ? painted.textures : null;
  const prefetchPaint = usePrefetchLiveryPaint();
  const nearby = nearbyLiveries.join('\n');
  useEffect(() => {
    if (textureKeys.length === 0) return;
    for (const livery of nearby.split('\n')) {
      if (livery) prefetchPaint(acfPath, readLivery, livery, fullTextures, textureKeys);
    }
  }, [prefetchPaint, acfPath, readLivery, fullTextures, textureKeys, nearby]);
  if (tourAsked && (interior !== undefined || interiorFailed) && tourVoice !== undefined) {
    setTourAsked(false);
    setTour((last) => ({
      request: (last?.request ?? 0) + 1,
      script: tourScriptFor(acfPath),
      voice: tourVoice,
    }));
  }
  // A tour called off or over, or the preview closed: its narration stops with it.
  const spoken = tour?.voice ?? null;
  useEffect(() => () => hushVoice(spoken), [spoken]);
  // Weight and balance over the aircraft: the load the Weight & Fuel dialog sets, where it sits.
  const [balanceShown, setBalanceShown] = useState(false);
  const units = useUnits();
  const loadedAircraft = useLaunchStore((s) => s.selectedAircraft);
  const payload = useLaunchStore((s) => s.payloadWeights);
  const tankPercent = useLaunchStore((s) => s.tankPercentages);
  // The store's aircraft is the one shown, once both are of the same .acf.
  const balanceAircraft =
    loadedAircraft?.path === acfPath && loadedAircraft.balance && model?.restPitch !== undefined
      ? loadedAircraft
      : null;
  const balance = useMemo(
    () => (balanceAircraft ? loadedBalance(balanceAircraft, payload, tankPercent) : null),
    [balanceAircraft, payload, tankPercent]
  );
  const balanceView = useMemo((): { marks: BalanceMarks; labels: BalanceLabels } | null => {
    if (!balanceShown || !balanceAircraft?.balance || !balance) return null;
    const capacities = tankCapacities(balanceAircraft);
    const fuel = balanceAircraft.tankNames.map(
      (_, i) => ((capacities[i] ?? 0) * (tankPercent[i] ?? 0)) / 100
    );
    const loads = balanceAircraft.payloadStations.map((station, i) => ({
      load: payload[i] ?? 0,
      max: station.maxWeight,
    }));
    const good = balance.withinLimits && !balance.overweight;
    return {
      marks: {
        balance: balanceAircraft.balance,
        stations: loads,
        // A tank the file names but gives no room holds no fuel, and is not drawn.
        tanks: capacities.map((capacity, i) => (capacity > 0 ? (tankPercent[i] ?? 0) / 100 : null)),
        cg: balance.cg,
        withinLimits: good,
      },
      labels: {
        stations: loads.map(({ load }, i) =>
          load > 0
            ? { name: balanceAircraft.payloadStations[i]?.name ?? '', value: units.weight(load) }
            : null
        ),
        tanks: fuel.map((lbs, i) =>
          lbs > 0 ? { name: balanceAircraft.tankNames[i] ?? '', value: units.weight(lbs) } : null
        ),
        cg: {
          heading: t('launcher.preview.balance.cg'),
          value: units.length(balance.cg, 2),
          detail: balance.overweight
            ? t('weightBalance.cg.overweight')
            : t('weightBalance.cg.share', { share: Math.round(balance.shareOfRange * 100) }),
        },
      },
    };
  }, [balanceShown, balanceAircraft, balance, payload, tankPercent, units, t]);
  const showBalance = (shown: boolean) => {
    setBalanceShown(shown);
    // Both cards sit at the same corner.
    if (shown) setPartsShown(false);
  };
  const movePart = (control: MovingControl, out: number) =>
    setParts((now) => ({ ...now, [control]: control === 'gear' ? 1 - out : out }));
  const partsAtRest = MOVING_CONTROLS.every(
    (control) => parts[control] === CONTROLS_AT_REST[control]
  );
  const pictureSize = useLaunchStore((state) => state.quickPictureSize);
  const setPictureSize = useLaunchStore((state) => state.setQuickPictureSize);
  const choosePictureSize = (size: string) => {
    if (size) setPictureSize(size as PictureSize);
  };
  const takePicture = (traced?: TraceChoice) => {
    setTakingPicture(true);
    const stop = new AbortController();
    callOff.current = stop;
    setTracing({ stage: traced ? 'building' : 'gathering', done: null });
    setPicture((last) => ({
      request: (last?.request ?? 0) + 1,
      size: pictureSize,
      traced,
      calledOff: stop.signal,
    }));
  };
  // A stage with nothing done yet has no figure to show; the tracing stage is timed from the
  // first reading of it (see `traceTimeLeft`).
  const traceShare = tracing?.done ? Math.round(tracing.done * 100) : null;
  const tracedFrom = useRef<TraceReading | null>(null);
  const [traceLeftMs, setTraceLeftMs] = useState<Milliseconds | null>(null);
  const noteTracing = useCallback((progress: TraceProgress) => {
    setTracing(progress);
    if (progress.stage !== 'rendering' || progress.done === null) {
      tracedFrom.current = null;
      return void setTraceLeftMs(null);
    }
    const reading = { done: progress.done, at: performance.now() };
    tracedFrom.current ??= reading;
    setTraceLeftMs(traceTimeLeft(tracedFrom.current, reading));
  }, []);
  const traceChoice = useLaunchStore((state) => state.tracedPicture);
  const setTraceChoice = useLaunchStore((state) => state.setTracedPicture);
  const tracePace = useLaunchStore((state) => state.tracePace);
  const setTracePace = useLaunchStore((state) => state.setTracePace);
  const [pictureMenu, setPictureMenu] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  // The film's bars fit the frame through the whole tour: a window resized or made full screen
  // keeps the picture cropped and the subtitle on black.
  useEffect(() => {
    const shown = frame.current;
    if (!touring || !shown) return;
    const watch = new ResizeObserver(() =>
      setLetterbox(filmBarPx(shown.clientWidth, shown.clientHeight))
    );
    watch.observe(shown);
    return () => watch.disconnect();
  }, [touring]);
  // The view's shape is read as the panel opens: a traced picture keeps it.
  const [viewShape, setViewShape] = useState<{ width: number; height: number } | null>(null);
  const openPictureMenu = (open: boolean) => {
    const shown = frame.current;
    if (open && shown) setViewShape({ width: shown.clientWidth, height: shown.clientHeight });
    setPictureMenu(open);
  };
  // The wait a traced picture of this size and quality will be, from this computer's last one.
  const traceWaitMs =
    tracePace === null || !viewShape
      ? null
      : traceEstimate(
          tracedPictureSize(viewShape, traceChoice.size),
          traceChoice.quality,
          tracePace
        );
  const chooseTraceSize = (size: string) => {
    if (size) setTraceChoice({ size: size as TraceSize });
  };
  const chooseTraceQuality = (quality: string) => {
    if (quality) setTraceChoice({ quality: quality as TraceQuality });
  };
  // Which of the two pictures the panel is set up for.
  const [pictureKind, setPictureKind] = useState<'quick' | 'traced'>('quick');
  const choosePictureKind = (kind: string) => {
    if (kind === 'quick' || kind === 'traced') setPictureKind(kind);
  };
  const takeQuick = () => {
    setPictureMenu(false);
    takePicture();
  };
  const takeTraced = () => {
    setPictureMenu(false);
    takePicture(traceChoice);
  };
  const savePicture = useCallback(
    (png: Blob | null) => {
      setTakingPicture(false);
      setTracing(null);
      if (!png) return;
      const subject: PictureSubject = {
        aircraftCode,
        aircraftName,
        livery: liveryName,
        takenAt: new Date(),
        start: startPosition
          ? {
              airport: startPosition.type === 'custom' ? '' : startPosition.airport,
              name: startPosition.name,
              latitude: startPosition.latitude,
              longitude: startPosition.longitude,
              heading: startPosition.heading,
            }
          : undefined,
        traced: Boolean(picture?.traced),
      };
      void png
        .arrayBuffer()
        .then((bytes) => {
          const named = new Blob([addPngText(new Uint8Array(bytes), pictureText(subject))], {
            type: 'image/png',
          });
          const url = URL.createObjectURL(named);
          Object.assign(document.createElement('a'), {
            href: url,
            download: pictureFileName(subject),
          }).click();
          URL.revokeObjectURL(url);
          setPictureSaved(true);
        })
        .catch((error: unknown) => {
          logger.renderer.warn('3D preview: picture not saved', errorMessage(error));
        });
    },
    [aircraftCode, aircraftName, liveryName, startPosition, picture]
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

  // The scenery outside X-Plane's hangar is waited for, unless its files could not be read.
  const sceneryDue = Boolean(hangar) && (!apronAnswered || Boolean(apron));
  const busy = isPending || isPlaceholderData || shownModel !== model || settledModel !== model;
  // The cards and buttons, hidden while a tour runs.
  const chrome = !busy && !touring;
  // The tour sets the hangar its own way while it runs, and gives the pilot's back after.
  // Until the film is over, that is: the pilot's own comes back under its last black.
  const filming = touring && !wrapped;
  const hallSet = filmSet({ doorOpen, aircraftLights: lightsOn }, filming);
  // The tour is filmed in the hall: it takes the aircraft back in while it runs.
  const onRamp = rampWanted && Boolean(hangar) && !filming;
  // Opening the view: the bar moves on as the hangar and the aircraft are read, and the
  // picture is shown once the aircraft is built.
  const modelRead = !isPending && !isPlaceholderData;
  const built = modelRead && shownModel === model;
  const sceneryPlaced = !sceneryDue || sceneryBuilt;
  const loading = (
    <PreviewLoading
      label={
        !modelRead
          ? t('launcher.preview.loading.reading')
          : !built
            ? t('launcher.preview.loading.building')
            : !sceneryPlaced
              ? t('launcher.preview.loading.scenery')
              : t('launcher.preview.loading.light')
      }
      share={
        (Number(!hangarPending) +
          Number(modelRead) +
          Number(built) +
          Number(built && sceneryPlaced)) /
        OPENING_STEPS
      }
    />
  );
  const tourWaits = touring ? tourProgress : null;
  // The walk's keys are read by position, so the hint names them as this keyboard prints them.
  const walkKeys = {
    move: WALK_KEY_CODES.move.map(keyCapOf).join(' '),
    down: keyCapOf(WALK_KEY_CODES.down),
    up: keyCapOf(WALK_KEY_CODES.up),
    turnLeft: keyCapOf(WALK_KEY_CODES.turnLeft),
    turnRight: keyCapOf(WALK_KEY_CODES.turnRight),
    crouch: keyCapOf(WALK_KEY_CODES.crouch),
    torch: keyCapOf(WALK_KEY_CODES.torch),
  };
  return (
    <div
      ref={frame}
      className={cn(
        expanded ? 'bg-background fixed inset-x-0 top-9 bottom-0 z-50' : 'relative h-full w-full'
      )}
      // A click anywhere on the view calls a running tour off.
      onPointerDown={touring ? stopTour : undefined}
    >
      {model && !hangarPending && (
        <SectionErrorBoundary name="aircraft-3d-preview">
          <Suspense fallback={loading}>
            <Aircraft3DView
              model={model}
              hangar={hall}
              chosenLens={lens}
              apron={apron}
              doorOpen={hallSet.doorOpen || onRamp}
              onRamp={onRamp}
              hangarLit={hangarLit}
              highDetail={highDetail}
              floorReflection={floorReflection}
              depthOfField={depthOfField}
              lightsOn={hallSet.aircraftLights}
              sun={sunAndMoon?.sun}
              moon={sunAndMoon?.moon}
              cloudCover={clouds}
              visibility={sight}
              wetApron={wetApron}
              air={air}
              view={view}
              tour={tour}
              onTourEnd={tourOver}
              onTourLine={setSpokenLine}
              onTourProgress={setTourProgress}
              onTourWrap={wrapTour}
              sceneryDue={sceneryDue}
              onSceneryBuilt={noteSceneryBuilt}
              onSettled={noteSettled}
              walking={walking || seated}
              seated={seated}
              onReady={onReady}
              controls={parts}
              interior={insideWanted ? interior : null}
              hiddenParts={partsHidden}
              paint={paint}
              balance={touring ? null : balanceView}
              onMovingControls={setMovingControls}
              picture={picture}
              onPicture={savePicture}
              onPictureProgress={noteTracing}
              onPicturePace={setTracePace}
              stats={stats}
            />
          </Suspense>
        </SectionErrorBoundary>
      )}
      <AnimatePresence>{busy && loading}</AnimatePresence>
      {/* A tour's black, before it rolls and after it ends: what is being waited for. */}
      <AnimatePresence>
        {tourWaits && (
          <PreviewLoading
            film
            label={
              tourWaits.stage === 'preparing'
                ? t('launcher.preview.loading.tour')
                : t('launcher.preview.loading.back')
            }
            share={tourWaits.share}
          />
        )}
      </AnimatePresence>
      {/* Another livery's paint on its way: the aircraft keeps the last one until it is here. */}
      {!busy && repainted && painting && (
        <div className="bg-popover/80 pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-lg p-1.5 backdrop-blur-sm">
          <Spinner className="text-primary size-4" />
        </div>
      )}
      {chrome && (
        <div className={cn(TOOLBAR_CLASS, 'absolute bottom-3 left-3')}>
          {hangar && (
            <PreviewToolButton
              label={onRamp ? t('launcher.preview.toHangar') : t('launcher.preview.toRamp')}
              onClick={() => {
                if (walking) setWalking(false);
                setRampWanted(!rampWanted);
              }}
              active={onRamp}
            >
              {onRamp ? (
                <Warehouse className="h-3.5 w-3.5" />
              ) : (
                <PlaneTakeoff className="h-3.5 w-3.5" />
              )}
            </PreviewToolButton>
          )}
          {hangar && !onRamp && (
            <PreviewToolButton
              label={doorOpen ? t('launcher.preview.closeDoor') : t('launcher.preview.openDoor')}
              onClick={toggleDoor}
            >
              {doorOpen ? (
                <DoorClosed className="h-3.5 w-3.5" />
              ) : (
                <DoorOpen className="h-3.5 w-3.5" />
              )}
            </PreviewToolButton>
          )}
          {hangar && (
            <PreviewToolButton
              label={hangarLit ? t('launcher.preview.lampsOff') : t('launcher.preview.lampsOn')}
              onClick={() => setHangarLit(!hangarLit)}
            >
              {hangarLit ? (
                <LightbulbOff className="h-3.5 w-3.5" />
              ) : (
                <Lightbulb className="h-3.5 w-3.5" />
              )}
            </PreviewToolButton>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <PreviewToolButton label={t('launcher.preview.extras')}>
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </PreviewToolButton>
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
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {t('launcher.preview.lens')}
                  </span>
                  <span className="xp-value shrink-0">
                    {lens === undefined
                      ? t('launcher.preview.lensAuto')
                      : t('launcher.preview.lensValue', { degrees: lens })}
                  </span>
                  <Button
                    variant="outline"
                    size="xs"
                    className="shrink-0"
                    disabled={lens === undefined}
                    onClick={() => setLens(undefined)}
                  >
                    {t('launcher.preview.lensAuto')}
                  </Button>
                </div>
                <Slider
                  min={LENS_RANGE.min}
                  max={LENS_RANGE.max}
                  step={1}
                  value={[lens ?? NATURAL_LENS]}
                  onValueChange={([degrees]) => setLens(degrees)}
                  aria-label={t('launcher.preview.lens')}
                />
                <span className="text-muted-foreground block text-xs">
                  {t('launcher.preview.lensHint')}
                </span>
              </div>
              {(movingControls.length > 0 || partSwitches.length > 0) && (
                <label className="flex cursor-pointer items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {t('launcher.preview.parts.label')}
                  </span>
                  <Switch
                    checked={partsShown}
                    onCheckedChange={(shown) => {
                      setPartsShown(shown);
                      if (shown) setBalanceShown(false);
                    }}
                  />
                </label>
              )}
              <label className="flex cursor-pointer items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm">
                  {t('launcher.preview.interior')}
                </span>
                {interiorLoading && insideWanted && <Spinner className="size-3.5 shrink-0" />}
                <Switch checked={insideWanted} onCheckedChange={showInside} />
              </label>
            </PopoverContent>
          </Popover>
        </div>
      )}
      {chrome && balanceShown && balanceAircraft && balance && (
        <BalanceCard
          aircraft={balanceAircraft}
          balance={balance}
          onClose={() => setBalanceShown(false)}
        />
      )}
      {/* At the side and out of the aircraft's way: the parts are watched while they move. */}
      {chrome && partsShown && (movingControls.length > 0 || partSwitches.length > 0) && (
        <div
          ref={partsCard}
          className={cn(
            'bg-popover/80 border-border z-10 w-60 max-w-[calc(100%-1.5rem)] space-y-2 rounded-lg border p-3 backdrop-blur-sm',
            partsAt ? 'fixed' : 'absolute top-3 left-3'
          )}
          style={partsAt ? { left: partsAt.x, top: partsAt.y } : undefined}
        >
          {/* Dragged by its heading only: a drag on a slider moves the part, not the card. */}
          <div
            className="flex cursor-grab items-center gap-2 select-none active:cursor-grabbing"
            onMouseDown={dragParts}
            onDoubleClick={homeParts}
          >
            <span className="xp-section-heading min-w-0 flex-1 truncate">
              {t('launcher.preview.parts.label')}
            </span>
            <Button
              variant="outline"
              size="xs"
              className="shrink-0"
              disabled={partsAtRest}
              onClick={() => setParts(CONTROLS_AT_REST)}
            >
              {t('launcher.preview.parts.reset')}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0"
              aria-label={t('common.close')}
              title={t('common.close')}
              onClick={() => setPartsShown(false)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          {movingControls.map((control) => (
            <div key={control} className="flex items-center gap-3">
              <span className="w-24 shrink-0 truncate text-xs">
                {t(`launcher.preview.parts.${control}`)}
              </span>
              <Slider
                className="min-w-0 flex-1"
                min={0}
                max={1}
                step={0.01}
                value={[control === 'gear' ? 1 - parts.gear : parts[control]]}
                onValueChange={([out]) => movePart(control, out ?? 0)}
                aria-label={t(`launcher.preview.parts.${control}`)}
              />
            </div>
          ))}
          {partSwitches.length > 0 && (
            <>
              <span className="xp-section-heading block truncate pt-1">
                {t('launcher.preview.parts.addon')}
              </span>
              {/* As many as the add-on has: Laminar's F-14 has more than a hundred. */}
              <ScrollArea viewportClassName="max-h-48">
                <div className="space-y-1.5 pr-3">
                  {partSwitches.map((dataref) => (
                    <label
                      key={dataref}
                      className="flex cursor-pointer items-center gap-3"
                      title={dataref}
                    >
                      <span className="min-w-0 flex-1 truncate text-xs">
                        {addonPartLabel(dataref)}
                      </span>
                      <Switch
                        checked={!partsHidden.includes(dataref)}
                        onCheckedChange={(shown) => setPartHidden(acfPath, dataref, !shown)}
                      />
                    </label>
                  ))}
                </div>
              </ScrollArea>
            </>
          )}
        </div>
      )}
      {chrome && (
        <div className={cn(TOOLBAR_CLASS, 'absolute top-3 right-3 max-w-[calc(100%-1.5rem)]')}>
          {!walking && !seated && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="xs" className="min-w-0" onClick={startTour}>
                  <Clapperboard className="h-3.5 w-3.5" />
                  <span className="truncate">{t('launcher.preview.tour.start')}</span>
                  {narrated && <AudioLines className="text-primary h-3 w-3" aria-hidden />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {narrated ? t('launcher.preview.tour.narrated') : t('launcher.preview.tour.silent')}
              </TooltipContent>
            </Tooltip>
          )}
          {!walking && !seated && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <PreviewToolButton label={t('launcher.preview.views.label')}>
                  <Rotate3d className="h-3.5 w-3.5" />
                </PreviewToolButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {VIEW_BUTTONS.filter((preset) => preset !== 'outside' || (hangar && !onRamp)).map(
                  (preset) => (
                    <DropdownMenuItem key={preset} onSelect={() => lookFrom(preset)}>
                      {t(`launcher.preview.views.${preset}`)}
                    </DropdownMenuItem>
                  )
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => lookFrom(opening)}>
                  <RotateCcw className="h-4 w-4" />
                  {t('launcher.preview.views.reset')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Separator orientation="vertical" className="mx-0.5 h-4" />
          {!onRamp && (
            <PreviewToolButton
              label={walking ? t('launcher.preview.walkStop') : t('launcher.preview.walk')}
              active={walking}
              onClick={toggleWalking}
            >
              <Footprints className="h-3.5 w-3.5" />
            </PreviewToolButton>
          )}
          {model?.pilotEye && (
            <PreviewToolButton
              label={seated ? t('launcher.preview.seatStop') : t('launcher.preview.seat')}
              active={seated}
              onClick={toggleSeated}
            >
              <Armchair className="h-3.5 w-3.5" />
            </PreviewToolButton>
          )}
          {balanceAircraft && (
            <PreviewToolButton
              label={t('launcher.preview.balance.button')}
              active={balanceShown}
              onClick={() => showBalance(!balanceShown)}
            >
              <Scale className="h-3.5 w-3.5" />
            </PreviewToolButton>
          )}
          <Separator orientation="vertical" className="mx-0.5 h-4" />
          {canTrace ? (
            <Popover open={pictureMenu} onOpenChange={openPictureMenu}>
              <PopoverTrigger asChild>
                <PreviewToolButton
                  label={t('launcher.preview.savePicture')}
                  disabled={takingPicture}
                >
                  {takingPicture ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                </PreviewToolButton>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 space-y-3 p-3">
                <ToggleGroup
                  type="single"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  value={pictureKind}
                  onValueChange={choosePictureKind}
                >
                  <ToggleGroupItem value="quick" className="min-w-0 flex-1 text-xs">
                    <span className="truncate">{t('launcher.preview.pictureQuick')}</span>
                  </ToggleGroupItem>
                  <ToggleGroupItem value="traced" className="min-w-0 flex-1 text-xs">
                    <span className="truncate">{t('launcher.preview.pictureTraced')}</span>
                  </ToggleGroupItem>
                </ToggleGroup>
                <div className="flex items-center gap-3">
                  <span className="text-muted-foreground min-w-0 flex-1 truncate text-sm">
                    {t('launcher.preview.traceSize.label')}
                  </span>
                  {pictureKind === 'traced' ? (
                    <ToggleGroup
                      type="single"
                      size="sm"
                      variant="outline"
                      value={traceChoice.size}
                      onValueChange={chooseTraceSize}
                    >
                      {TRACE_SIZES.map((size) => (
                        <ToggleGroupItem key={size} value={size} className="font-mono text-xs">
                          {TRACE_LONG_SIDE_PX[size]}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  ) : (
                    <ToggleGroup
                      type="single"
                      size="sm"
                      variant="outline"
                      value={pictureSize}
                      onValueChange={choosePictureSize}
                    >
                      {PICTURE_SIZES.map((size) => (
                        <ToggleGroupItem key={size} value={size} className="font-mono text-xs">
                          {PICTURE_LONG_SIDE_PX[size]}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                </div>
                {pictureKind === 'traced' && (
                  <>
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground min-w-0 flex-1 truncate text-sm">
                        {t('launcher.preview.traceQuality.label')}
                      </span>
                      <ToggleGroup
                        type="single"
                        size="sm"
                        variant="outline"
                        value={traceChoice.quality}
                        onValueChange={chooseTraceQuality}
                      >
                        {TRACE_QUALITIES.map((quality) => (
                          <ToggleGroupItem key={quality} value={quality} className="text-xs">
                            <span className="truncate">
                              {t(`launcher.preview.traceQuality.${quality}`)}
                            </span>
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </div>
                    <p className="text-muted-foreground line-clamp-2 text-xs">
                      {traceWaitMs === null
                        ? t('launcher.preview.traceWait.unknown')
                        : traceWaitMs < 60_000
                          ? t('launcher.preview.traceWait.underMinute')
                          : t('launcher.preview.traceWait.minutes', {
                              count: Math.round(traceWaitMs / 60_000),
                            })}
                    </p>
                  </>
                )}
                <Button
                  size="sm"
                  className="w-full"
                  onClick={pictureKind === 'traced' ? takeTraced : takeQuick}
                >
                  <span className="truncate">
                    {pictureKind === 'traced'
                      ? t('launcher.preview.traceStart')
                      : t('launcher.preview.savePicture')}
                  </span>
                </Button>
              </PopoverContent>
            </Popover>
          ) : (
            <PreviewToolButton
              label={t('launcher.preview.savePicture')}
              disabled={takingPicture}
              onClick={() => takePicture()}
            >
              {takingPicture ? (
                <Spinner className="size-3.5" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
            </PreviewToolButton>
          )}
          <PreviewToolButton
            label={t(expanded ? 'launcher.preview.collapse' : 'launcher.preview.expand')}
            onClick={() => setExpanded((on) => !on)}
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </PreviewToolButton>
        </div>
      )}
      {/* The keys, on the bottom edge between the two corners' buttons, on the toolbars' own
          panel: read as easily over a sunlit apron as in a dark hall. */}
      {chrome && (
        <div className="pointer-events-none absolute inset-x-56 bottom-3 flex justify-center">
          <p className="bg-popover/70 text-foreground/90 line-clamp-2 max-w-full min-w-0 rounded-md px-2 py-0.5 text-center text-xs leading-snug backdrop-blur-sm">
            {seated
              ? t('launcher.preview.seatHint', walkKeys)
              : walking
                ? t('launcher.preview.walkHint', walkKeys)
                : t('launcher.preview.hint')}
          </p>
        </div>
      )}
      {/* The film's bars: they close in as a tour starts and open again as it ends. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 bg-black transition-[height] duration-700"
        style={{ height: letterbox }}
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-black transition-[height] duration-700"
        style={{ height: letterbox }}
      />
      {touring && <TourSubtitle voice={tour?.script?.voice} line={spokenLine} barPx={letterbox} />}
      {touring && (
        <Button
          variant="outline"
          size="xs"
          className="absolute right-3 bottom-3 min-w-0 backdrop-blur-sm"
          onClick={stopTour}
        >
          <Square className="h-3.5 w-3.5" />
          <span className="truncate">{t('launcher.preview.tour.stop')}</span>
        </Button>
      )}
      {/* Over everything while a picture is taken: the view is not to be turned meanwhile. */}
      {tracing && (
        <div className="bg-background/60 absolute inset-0 z-10 flex items-center justify-center p-3 backdrop-blur-sm">
          <div
            role="status"
            className="bg-popover border-border flex w-72 max-w-full min-w-0 flex-col gap-3 rounded-lg border p-4"
          >
            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="text-foreground min-w-0 truncate text-sm">
                {t(`launcher.preview.tracing.${tracing.stage}`)}
              </span>
              {traceShare === null ? (
                <Spinner className="size-3.5 shrink-0" />
              ) : (
                <span className="text-muted-foreground shrink-0 font-mono text-xs">
                  {t('launcher.preview.tracing.percent', { percent: traceShare })}
                </span>
              )}
            </div>
            {/* With no figure yet the whole bar pulses: the work is going on, not stuck at nought. */}
            <Progress
              className={cn('h-1', traceShare === null && 'animate-pulse')}
              value={traceShare ?? 100}
            />
            <p className="text-muted-foreground line-clamp-2 text-xs">
              {tracing.stage === 'gathering'
                ? t('launcher.preview.tracing.gatherWait')
                : traceLeftMs === null
                  ? t('launcher.preview.tracing.wait')
                  : traceLeftMs < 60_000
                    ? t('launcher.preview.tracing.underMinute')
                    : t('launcher.preview.tracing.minutesLeft', {
                        count: Math.round(traceLeftMs / 60_000),
                      })}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="self-end"
              onClick={() => callOff.current?.abort()}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
