import {
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { Canvas, addAfterEffect, addEffect, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing';
import {
  type BloomEffect,
  type EffectComposer as EffectChain,
  ToneMappingMode,
} from 'postprocessing';
import {
  Group,
  Spherical,
  type Texture,
  PerspectiveCamera as ThreePerspectiveCamera,
  Vector2,
  Vector3,
} from 'three';
import { paintedTextures } from '@/lib/aircraftModel/liveryPaint';
import {
  CONTROLS_AT_REST,
  type ControlShares,
  type MovingControl,
} from '@/lib/aircraftModel/movingParts';
import { errorMessage } from '@/lib/utils/errors';
import { toRadians } from '@/lib/utils/geomath/sphere';
import logger from '@/lib/utils/loggerRenderer';
import { smoothstep } from '@/lib/utils/math';
import { useDebugStore } from '@/stores/debugStore';
import { ALL_PREVIEW_PARTS, usePreviewDebugStore } from '@/stores/previewDebugStore';
import type { AircraftModel, AircraftModelTexture, HangarScene } from '@/types/aircraftModel';
import type { Degrees, Lux, Meters, Milliseconds, Radians, Seconds } from '@/types/units';
import { AutoExposure } from './AutoExposure';
import { type BalanceLabels, BalanceOverlay } from './BalanceOverlay';
import { FloorShadow } from './FloorShadow';
import { FrameProbe } from './FrameProbe';
import { HandTorchLight } from './HandTorchLight';
import { Hangar, hangarSizeFor } from './Hangar';
import { LibrarySky } from './LibrarySky';
import { WalkAround } from './WalkAround';
import { type HangarStanding, XPlaneHangar } from './XPlaneHangar';
import { type BuiltLamps, LAMP_LAYER, buildAircraftLamps } from './aircraftLamps';
import { type BalanceMarks } from './balanceMarks';
import { type BuiltAircraft, buildAircraft } from './buildAircraft';
import {
  type CameraFrame,
  type CameraPose,
  type CameraPreset,
  QUARTER_AZIMUTH,
  TRUSS_HEIGHT_SHARE,
  framingDistance,
  lensToFrame,
  outsideRadius,
  poseBetween,
  presetPose,
  roomInHall,
  steepestUnder,
} from './cameraPresets';
import {
  TOUR_EXPOSURE,
  TOUR_FADE_S,
  TOUR_SUN,
  type TourAct,
  type TourLook,
  type TourPoint,
  actAt,
  inStepWithLine,
  shotStart,
  tourActs,
} from './cinematicTour';
import { createDepthRange } from './depthRange';
import { trimEffectChain } from './effectChain';
import { entryTimeline } from './entryTiming';
import { floorMirrorMoving } from './floorMirror';
import { HeldLightPass } from './heldLight';
import { takeAircraft } from './keptScene';
import { flashAt } from './lampGlow';
import { blurWidthPx, focusDistance, lensRadius, throughLens } from './lens';
import { LENS_GLARE, incidentForExposure } from './metering';
import { orbitStepPx, stepIsSeen } from './orbitGlide';
import { APRON_REACH, type OutsideAir, SCENERY_REACH } from './outdoors';
import {
  DEFAULT_PICTURE_SIZE,
  type PictureSize,
  pictureRatioFor,
  pixelRatioFor,
} from './pixelBudget';
import { type PreviewStats, noteCard, noteFrame } from './previewStats';
import { lampsShadowAircraft, rampCameraReach, rampStandZ } from './ramp';
import { onDisc, withinPixel } from './sampling';
import {
  CLEAR_VISIBILITY,
  type ClearSky,
  MIDDAY_SUN,
  type SunPlace,
  daySky,
  skyAt,
} from './skyLook';
import { REGATHER_FADE_FRAMES, STILL_FRAMES, StillFramePass, framesForBlur } from './stillFrame';
import { KEY_OVER_HALL, createStudioRig } from './studioRig';
import { type TourScript, VOICE_AIR_S, scriptPlans } from './tourScripts';
import { clearViewPast, findTourSubjects } from './tourSubjects';
import { type TourVoice, hushVoice, lineLengths, playLine } from './tourVoice';
import { TRACE_LONG_SIDE_PX, type TraceChoice, type TraceProgress } from './traceSupport';
import { tracePicture } from './tracedPicture';
import { sceneTextures, sendSome } from './warmUp';
import { WhiteBalanceEffect } from './whiteBalance';

/** The camera starts where a person standing on the hangar floor would see the aircraft from. */
const EYE_HEIGHT: Meters = 1.7;
/** On foot the lens is a person's own view, and comes close enough to read a placard. */
const WALKING_FIELD_OF_VIEW: Degrees = 60;
const WALKING_NEAR: Meters = 0.1;
/** How close to a wall a person on foot gets: clear of the columns that stand out from it. */
const WALL_STANDOFF: Meters = 2;
/** On foot outside, a person keeps this far inside the apron's edge, and this far either side of the door's middle. */
const APRON_EDGE_STANDOFF: Meters = 25;
const APRON_WALK_HALF_WIDTH: Meters = 120;
/** The steepest the camera looks down from: nearly overhead. */
const STEEPEST_PHI: Radians = 0.25;
/** How long the camera takes to glide to a preset. */
const GLIDE_S: Seconds = 0.7;
/** A tour frame never steps further than this, so a stalled frame does not skip a shot. */
const TOUR_STEP_LIMIT_S: Seconds = 0.1;
/**
 * A tour's change of light is made in the dark, and the picture comes back only once the hall's
 * light has settled: at least this long, and never longer than the most.
 */
const SETTING_LEAST_S: Seconds = 0.3;
const SETTING_MOST_S: Seconds = 3;
/**
 * The pilot's own hangar is waited for longer when a tour hands it back: the door travels, the
 * aircraft may go back out on the ramp, and the picture comes up only once all of it is done.
 */
const RETURN_LEAST_S: Seconds = 0.6;
/** Frames in a row with nothing left to arrive before a newly opened view is called settled. */
const SETTLED_FRAMES = 4;
const RETURN_MOST_S: Seconds = 10;
/** The warm-up's three parts as shares of its bar: textures sent, shaders built, shots rehearsed. */
const WARM_TEXTURES_SHARE = 0.6;
const WARM_SHADERS_SHARE = 0.7;
/** The longest the warm-up before a film may take (see `warming`). */
const WARM_MOST_S: Seconds = 15;
/** How long a frame of the warm-up may spend sending textures. */
const WARM_SLICE_MS: Milliseconds = 30;
/** Outside, the camera keeps to the apron in front of the door: this far either side of head-on. */
const OUTSIDE_SWING: Radians = 0.5;
/** Outside, the camera may step back this much farther than where the view opens. */
const OUTSIDE_STEP_BACK = 1.3;
/** Outside, the camera comes no closer than this beyond the door. */
const DOOR_CLEARANCE: Meters = 3;
/** The view sees the default layer and the aircraft's lamp discs, which the floor mirror leaves out. */
const VIEW_LAYERS = 1 | (1 << LAMP_LAYER);
/** Draw a frame only when the camera or the scene changed. */
const FRAME_LOOP = 'demand';
/** Edges are smoothed by the effect chain's own multisampled buffer. */
const GL_OPTIONS = { antialias: false, powerPreference: 'high-performance' } as const;
/** The soft shading's preset: 64 rays a pixel under a tight blur. */
const AO_QUALITY = 'High';
/** The lamps' and the sun's shadow maps are read softly. */
const SHADOW_KIND = 'percentage';
/** The part of the occlusion pass this view drives (the package ships no types). */
interface OcclusionPass {
  enabled: boolean;
  configuration: { intensity: number };
  setQualityMode(mode: typeof AO_QUALITY): void;
}
/** After the effect chain has drawn the frame (it draws at priority 1). */
const AFTER_EFFECTS = 2;
/** How long the camera must be still before the full-quality frame is drawn. */
const SETTLE_MS: Milliseconds = 220;
/**
 * Samples per pixel that smooth edges at rest. A moving frame goes without: the same frame time
 * then draws twice the pixels, which sharpens a turning view more than smoothing a coarse one.
 */
const EDGE_SAMPLES = 4;
/** A blur narrower than this, in pixels, leaves no copies to see: the picture is sharp. */
const SHARP_BLUR_PX = 2;
const AO_INTENSITY = 3.2;
/** How far the soft shading reaches, as a share of the space in view. */
const AO_REACH_SHARE = 0.035;
/** The shading fades in over this long once the camera rests, so it does not flash on. */
const AO_FADE_MS: Milliseconds = 250;

/** What a tour's black picture is waiting for (see `onTourProgress`). */
export interface TourProgress {
  stage: 'preparing' | 'returning';
  /** How far along, 0 to 1; null when it cannot be told. */
  share: number | null;
}

interface Aircraft3DViewProps {
  model: AircraftModel;
  /** X-Plane's own hangar; without it the preview builds one. */
  hangar?: HangarScene | null;
  /** The lens set by hand; left out, the one that keeps the whole aircraft in view. */
  chosenLens?: Degrees;
  /** What stands outside X-Plane's hangar; left out, the apron is bare. */
  apron?: AircraftModel | null;
  /** The hangar door, when the hangar is X-Plane's. */
  doorOpen?: boolean;
  /**
   * The aircraft stands out on the ramp in front of the open door, the hangar behind its tail
   * (X-Plane's hangar only, see `rampStandZ`). It is put there, not taxied.
   */
  onRamp?: boolean;
  /** The hangar's own lamps are on, when the hangar is X-Plane's. */
  hangarLit?: boolean;
  /**
   * Everything on, for a graphics card with room to spare: the screen's full pixel ratio, the
   * soft shading kept while the camera moves, and the lamps' shadows on the aircraft itself.
   */
  highDetail?: boolean;
  /** The hangar floor mirrors the aircraft. */
  floorReflection?: boolean;
  /** The still picture is taken through a wide-open lens (see `throughLens`). */
  depthOfField?: boolean;
  /** The aircraft's navigation, beacon, landing and taxi lamps are lit. */
  lightsOn?: boolean;
  /** Where the sun stands where and when the flight starts; a clear afternoon when left out. */
  sun?: SunPlace;
  /** Where the moon stands then; not drawn when left out. */
  moon?: SunPlace;
  /** How much of the sky is cloud, 0 to 1; a few clouds when left out. */
  cloudCover?: number;
  /** How far one sees in the weather; clear air when not given. */
  visibility?: Meters;
  /** The wind, rain and snow outside; still and dry when left out. */
  air?: OutsideAir;
  /** Rain has wetted the apron outside. */
  wetApron?: boolean;
  /** The view the camera glides to; a new `request` sends it there again. */
  view?: { preset: CameraPreset; request: number };
  /** The camera is a person walking round the aircraft (see `WalkAround`). */
  walking?: boolean;
  /** Called once the aircraft is on screen. */
  onReady?: () => void;
  /** How far each of the aircraft's moving parts is out; as the aircraft rests when left out. */
  controls?: ControlShares;
  /** With `walking`: the camera is the pilot's head, at the eye point the aircraft states. */
  seated?: boolean;
  /** The cockpit and cabin, once read: drawn inside the aircraft, moved by the same controls. */
  interior?: AircraftModel | null;
  /** The add-on parts kept out of sight, by the dataref that hides them (see `addonParts`). */
  hiddenParts?: readonly string[];
  /**
   * Another livery's textures laid over the aircraft and its cabin as they were read (see
   * `LiveryPaint`); none shows them as read.
   */
  paint?: Record<string, AircraftModelTexture> | null;
  /** Weight and balance drawn over the aircraft; none, and the preview is a picture. */
  balance?: { marks: BalanceMarks; labels: BalanceLabels } | null;
  /**
   * A new `request` films the aircraft (see `tourActs`), from its own `script` when it has one;
   * null calls a running tour off.
   */
  tour?: { request: number; script: TourScript | null; voice: TourVoice | null } | null;
  /** Called once a tour has handed the camera back. */
  onTourEnd?: () => void;
  /** The id of the line being spoken in a tour, for its subtitle; null between lines. */
  onTourLine?: (id: string | null) => void;
  /**
   * Told what the picture is waiting for while it is black around a tour: `preparing` with how
   * far along (0 to 1) before the film rolls, `returning` while the pilot's own hangar is set
   * again, null once there is a picture to see.
   */
  onTourProgress?: (progress: TourProgress | null) => void;
  /**
   * The scenery outside the hangar is on its way: the view is not called settled before it has
   * joined the hall.
   */
  sceneryDue?: boolean;
  /** Told once the scenery outside has joined the hall. */
  onSceneryBuilt?: () => void;
  /**
   * Told once per aircraft when the whole picture is in place: the aircraft built, the scenery
   * outside joined and the hall's light settled. Until then the view is not worth showing.
   */
  onSettled?: () => void;
  /** Told when the film is over and the picture black: the pilot's own hangar is due back. */
  onTourWrap?: () => void;
  /** Called with the controls that move something on the aircraft, once it is built. */
  onMovingControls?: (controls: MovingControl[]) => void;
  /** A new `request` takes the view as a picture, 4K on its long side, once it has settled. */
  picture?: { request: number; size: PictureSize; traced?: TraceChoice; calledOff?: AbortSignal };
  /** The picture as a PNG, or null when the canvas could not give one. */
  onPicture?: (png: Blob | null) => void;
  /** How far along a traced picture is (see `tracePicture`). */
  onPictureProgress?: (progress: TraceProgress) => void;
  /** The rays followed a millisecond while a picture was traced (see `tracePicture`). */
  onPicturePace?: (raysPerMs: number) => void;
  /** Filled with what the visit measures (see `PreviewStats`). */
  stats?: PreviewStats;
}

const NO_PARTS_HIDDEN: readonly string[] = [];

interface SceneProps extends Aircraft3DViewProps {
  /** The picture asked for is being drawn at its own size: hand it over once it has settled. */
  takingPicture: boolean;
  /** Black over the canvas, which a tour fades in and out across its cuts. */
  curtainRef: RefObject<HTMLDivElement | null>;
  /**
   * The camera or the scene started moving, or came to rest: the canvas is drawn coarser between.
   * A state setter, so `sceneChanged` stays one function.
   */
  onMovingChange: (moving: boolean) => void;
}

/** How far from the middle of the hall the camera can go before it nears a wall. */
function roomAround(hangar: HangarScene): Meters {
  const [minX, , minZ] = hangar.structure.boundsMin;
  const [maxX, , maxZ] = hangar.structure.boundsMax;
  return roomInHall(maxX - minX, maxZ - minZ);
}

function Scene({
  model,
  hangar: xplaneHangar,
  chosenLens,
  apron,
  doorOpen = false,
  onRamp = false,
  hangarLit = true,
  highDetail = false,
  floorReflection = false,
  depthOfField = false,
  lightsOn = false,
  sun,
  moon,
  cloudCover,
  visibility,
  wetApron = false,
  air,
  view,
  tour,
  onTourEnd,
  onTourLine,
  onTourProgress,
  onTourWrap,
  sceneryDue = false,
  onSceneryBuilt,
  onSettled,
  curtainRef,
  walking = false,
  onReady,
  controls,
  interior,
  hiddenParts = NO_PARTS_HIDDEN,
  paint = null,
  balance,
  seated = false,
  onMovingControls,
  picture,
  onPicture,
  onPictureProgress,
  onPicturePace,
  stats,
  takingPicture,
  onMovingChange,
}: SceneProps) {
  // What the drawn sky gives, once its tables are made (see `LibrarySky`).
  const [clear, setClear] = useState<ClearSky | null>(null);
  // A tour lights the hall as it films each act (see `TourLook`); otherwise the pilot's light.
  const [tourLook, setTourLook] = useState<TourLook | null>(null);
  const touring = tourLook !== null;
  const sky = useMemo(() => {
    // A tour is filmed at dawn under a clear sky, whatever the flight's hour and weather.
    if (touring) return skyAt(TOUR_SUN, 0, undefined, CLEAR_VISIBILITY, clear);
    if (sun) return skyAt(sun, cloudCover, moon, visibility, clear);
    return clear ? skyAt(MIDDAY_SUN, undefined, undefined, undefined, clear) : daySky();
  }, [touring, sun, cloudCover, moon, visibility, clear]);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const getState = useThree((state) => state.get);
  const [aircraft, setAircraft] = useState<BuiltAircraft | null>(null);
  // The developer panel's 3D tab: while it is open it measures the frames and may take parts out.
  const probed = useDebugStore((state) => state.detached.some((panel) => panel.id === '3d'));
  const chosenParts = usePreviewDebugStore((state) => state.switches);
  const parts = probed ? chosenParts : ALL_PREVIEW_PARTS;

  // A frame with ambient occlusion costs about twice one without (measured on the 737: 29 ms
  // against 11 ms), so the camera moves without it and it fades back in once the camera rests.
  // In high detail too: at a quarter of its rays it still kept an A330 from 60 frames a second.
  // All of it is done on the pass itself: a React update here redrew the whole scene, and taking
  // the pass out of the chain rebuilt its shaders, and either froze the view at every pause.
  // Once the shading is back, the still picture is gathered (see `StillFramePass`).
  const occlusion = useRef<OcclusionPass | null>(null);
  const effects = useRef<EffectChain | null>(null);
  const lensGlare = useRef<BloomEffect | null>(null);
  const fade = useRef(1);
  /** The camera has been still long enough for the still picture to be gathered. */
  const resting = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moving = useRef(false);
  // The mirror's flag outlives the view: the next one starts at rest.
  useEffect(
    () => () => {
      floorMirrorMoving.value = false;
    },
    []
  );
  const still = useMemo(() => new StillFramePass(), []);
  const held = useMemo(() => new HeldLightPass(), []);
  const whiteBalance = useMemo(() => new WhiteBalanceEffect(), []);
  useEffect(() => () => whiteBalance.dispose(), [whiteBalance]);
  const lampSampler = useRef<((sample: number | null) => void) | null>(null);
  const awaited = useRef(false);
  const bufferSize = useMemo(() => new Vector2(), []);
  const depthRange = useMemo(() => createDepthRange(), []);
  useEffect(() => () => depthRange.dispose(), [depthRange]);
  const lens = useRef({ open: false, walking: false, targetY: 0, standZ: 0 });
  /** The aircraft's lamps while they are lit, for their beacons and strobes to flash. */
  const litLamps = useRef<BuiltLamps | null>(null);
  // Set when the light changed, for the camera's exposure to be metered again (see `AutoExposure`).
  const lightChanged = useRef(true);
  /**
   * Set when the camera's exposure asked for a frame. The exposure is applied after the still
   * picture is gathered, so such a frame changes nothing in the scene and gathers nothing again.
   */
  const exposed = useRef(false);
  /** Set when the scene changed under a camera standing still: the still is gathered again over the one shown. */
  const regatherDue = useRef(false);
  /**
   * The scene keeps changing under the still camera (a slider dragged, the door travelling, the
   * hall's light settling). Each frame gathered moves the lamps and draws all their shadow maps
   * again, and through a lens measures the depth too: at a change on every frame that halved
   * the frame rate. Meanwhile the lamps stay in their pairs and the lens shut, and the whole
   * still is gathered once the scene has been quiet for `SETTLE_MS`.
   */
  const busy = useRef(false);
  const lastRegatherMs = useRef(-Infinity);
  const calm = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Frames in a row with the whole picture in place, since the aircraft was built (see `onSettled`). */
  const settledFrames = useRef(0);
  useEffect(() => () => still.dispose(), [still]);
  useEffect(() => () => held.dispose(), [held]);

  // Counts the times the graphics card gave the view its context back. The aircraft's decoded
  // pictures are freed once the card has them (see `freeOnceUploaded`), and a card that lost its
  // context has lost them too: the aircraft and its cabin are then built again from their files.
  const [contextsRestored, setContextsRestored] = useState(0);
  // What goes wrong on the graphics card is not a React error, so it is reported from here: a
  // shader that fails to build is a fault in the preview (once per visit is enough to find it),
  // a dropped context is the card's or the system's doing and is only counted.
  useEffect(() => {
    let reported = false;
    const { gl: renderer } = getState();
    renderer.debug.onShaderError = (context, program) => {
      if (reported) return;
      reported = true;
      const reason = context.getProgramInfoLog(program)?.slice(0, 400) ?? '';
      logger.renderer.error('3D preview shader failed', new Error(`Shader failed: ${reason}`), {
        gpu: stats?.renderer ?? null,
      });
    };
    if (stats) noteCard(stats, renderer.getContext());
    const canvas = renderer.domElement;
    const lost = () => {
      if (stats) stats.contextLost = true;
      logger.renderer.warn('3D preview lost its graphics context');
    };
    const restored = () => setContextsRestored((times) => times + 1);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      renderer.debug.onShaderError = null;
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [getState, stats]);

  /** The picture is no longer the one being gathered: the still starts again once all is quiet. */
  const interruptStill = useCallback(() => {
    resting.current = false;
    busy.current = false;
    if (calm.current) {
      clearTimeout(calm.current);
      calm.current = null;
    }
    if (still.gathering) {
      const { camera } = getState();
      if (camera instanceof ThreePerspectiveCamera) camera.clearViewOffset();
      lampSampler.current?.(null);
    }
    // Out of the effect chain until the camera rests (see `StillFramePass.sleep`).
    still.sleep();
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      resting.current = true;
      still.wake();
      // Back to the full picture: the canvas grows again and the still is gathered at that size.
      moving.current = false;
      floorMirrorMoving.value = false;
      if (effects.current) effects.current.multisampling = EDGE_SAMPLES;
      onMovingChange(false);
      const pass = occlusion.current;
      if (pass) {
        pass.setQualityMode(AO_QUALITY);
        if (!pass.enabled) {
          fade.current = 0;
          pass.configuration.intensity = 0;
          pass.enabled = true;
        }
      }
      invalidate();
    }, SETTLE_MS);
  }, [invalidate, getState, still, onMovingChange]);
  /** The camera or the scene changed: back to plain frames until it has been still a moment. */
  const sceneChanged = useCallback(() => {
    if (!moving.current) {
      moving.current = true;
      floorMirrorMoving.value = true;
      // The buffers are rebuilt for the coarser frame anyway (see `MOVING_PIXEL_BUDGET`).
      if (effects.current) effects.current.multisampling = 0;
      onMovingChange(true);
    }
    if (occlusion.current) occlusion.current.enabled = false;
    interruptStill();
  }, [interruptStill, onMovingChange]);
  /** Where the camera stood in the last frame drawn: the orbit's steps are measured from it. */
  const drawnFrom = useRef<Vector3 | null>(null);
  /** How far the picture slid since the last frame drawn (see `orbitGlide.ts`). */
  const stepSinceDrawnPx = useCallback((): number => {
    const { camera, controls, size } = getState();
    const from = drawnFrom.current;
    if (!from || !(camera instanceof ThreePerspectiveCamera)) return Infinity;
    const target = (controls as { target?: Vector3 } | null)?.target;
    if (!target) return Infinity;
    return orbitStepPx(
      from,
      camera.position,
      target,
      camera.fov,
      size.height * window.devicePixelRatio
    );
  }, [getState]);
  /** The orbit moved: a move only when it can be seen, so the glide's tail never stirs a settled picture. */
  const orbitMoved = useCallback(() => {
    if (stepIsSeen(stepSinceDrawnPx())) sceneChanged();
  }, [stepSinceDrawnPx, sceneChanged]);
  // The glide after a turn is drawn to its end, until it no longer slides the picture.
  useFrame(({ camera }) => {
    const seen = !walking && stepIsSeen(stepSinceDrawnPx());
    (drawnFrom.current ??= new Vector3()).copy(camera.position);
    if (seen) invalidate();
  });
  /**
   * Something changed under a camera that stands still: a part of the aircraft moved, the
   * hall's light settled, the door travelled. The picture stays as full as it was, with its
   * shading and at its size, and the still is gathered again over the one on screen, which the
   * new one fades in over (see `StillFramePass.start`). A slider is moved in small steps with
   * pauses between and the hall's light settles over many frames: dropping to plain frames at
   * each one made the hall and the apron flicker between two lights, the blur and the soft
   * shadows coming and going with them.
   */
  const regather = useCallback(() => {
    if (moving.current) {
      sceneChanged();
      return;
    }
    if (resting.current && still.gathering) {
      const now = performance.now();
      if (now - lastRegatherMs.current < SETTLE_MS && !busy.current) {
        busy.current = true;
        lampSampler.current?.(null);
      }
      lastRegatherMs.current = now;
      if (busy.current) {
        if (calm.current) clearTimeout(calm.current);
        calm.current = setTimeout(() => {
          calm.current = null;
          busy.current = false;
          regatherDue.current = true;
          invalidate();
        }, SETTLE_MS);
      }
      regatherDue.current = true;
      invalidate();
      return;
    }
    interruptStill();
  }, [sceneChanged, interruptStill, still, invalidate]);
  /** The camera's exposure asked for this frame: drawn without gathering the still again (see `exposed`). */
  const exposureChanged = useCallback(() => {
    exposed.current = true;
  }, []);
  // The picture: the frame that completes the still, at the size the canvas was given for it.
  const pictureDue = useRef(false);
  // A picture has been asked for and not yet handed over, or given up.
  const owed = useRef(false);
  const handOver = useCallback(
    (png: Blob | null) => {
      if (!owed.current) return;
      owed.current = false;
      pictureDue.current = false;
      onPicture?.(png);
    },
    [onPicture]
  );
  const tracedDue = useRef(false);
  const gatheredPercent = useRef(-1);
  useEffect(() => {
    pictureDue.current = takingPicture;
    owed.current = takingPicture;
    tracedDue.current = takingPicture && Boolean(picture?.traced);
    gatheredPercent.current = -1;
    // The canvas changes size for the picture and back, and neither draws a frame by itself:
    // the still is gathered afresh at the new size.
    sceneChanged();
    invalidate();
  }, [takingPicture, picture, sceneChanged, invalidate]);
  // Called off, the picture is given up at once, wherever it had got to: the still not yet
  // gathered, the tracer still being built, or half traced. The tracer stops when it next looks.
  useEffect(() => {
    const calledOff = picture?.calledOff;
    if (!calledOff) return;
    const giveUp = () => handOver(null);
    if (calledOff.aborted) giveUp();
    calledOff.addEventListener('abort', giveUp);
    return () => calledOff.removeEventListener('abort', giveUp);
  }, [picture, handOver]);
  // A view that goes away with a picture still owed says so, or its button would wait for ever;
  // and a tracer at work is told to stop.
  const leaving = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      leaving.current?.abort();
      handOver(null);
    },
    [handOver]
  );
  // Set further down, once it is known where the camera stands (see `tracePicture`).
  const skyGetsIn = useRef(true);
  // The aircraft and its cabin as drawn: a traced picture has their pictures decoded again.
  const drawnBuilds = useRef<BuiltAircraft[]>([]);
  useFrame(({ scene, camera }) => {
    if (!pictureDue.current || !still.complete) return;
    pictureDue.current = false;
    if (!picture?.traced) {
      gl.domElement.toBlob(handOver, 'image/png');
      return;
    }
    leaving.current = new AbortController();
    const stops = [leaving.current.signal, ...(picture.calledOff ? [picture.calledOff] : [])];
    tracePicture(gl, scene, camera as ThreePerspectiveCamera, {
      skyGetsIn: skyGetsIn.current,
      choice: picture.traced,
      pictures: async () => {
        const putAway = await Promise.all(drawnBuilds.current.map((built) => built.pictures()));
        return () => putAway.forEach((each) => each());
      },
      onPace: onPicturePace,
      // Nothing more is said of a picture that was given up while the tracer winds down.
      onProgress: (progress) => owed.current && onPictureProgress?.(progress),
      signal: AbortSignal.any(stops),
    })
      .catch((error: unknown) => {
        logger.renderer.warn('3D preview: traced picture failed', errorMessage(error));
        return null;
      })
      .then(handOver);
  }, AFTER_EFFECTS);

  // Switching detail: the view is drawn again at its new size, and the shading fades back in
  // once it rests.
  useEffect(() => {
    sceneChanged();
    invalidate();
  }, [highDetail, sceneChanged, invalidate]);
  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
      if (calm.current) clearTimeout(calm.current);
    },
    []
  );
  // A part taken out or put back changes the effect chain: the frame is drawn again from moving.
  useEffect(() => {
    sceneChanged();
    invalidate();
  }, [parts.occlusion, parts.glare, sceneChanged, invalidate]);
  useFrame(({ camera, scene }, deltaS) => {
    const pass = occlusion.current;
    // The soft shading is the one effect that reads the scene's depth.
    if (effects.current) trimEffectChain(effects.current, pass?.enabled ?? false);
    const flashing = litLamps.current?.flashes ? litLamps.current : null;
    const now = flashAt(performance.now() / 1000);
    // Moving, the flashes are simply drawn; at rest they stay out of the frames gathered and
    // are laid over the still picture afterwards (see `StillFramePass`).
    flashing?.setFlash(now.beacon, now.strobe);
    if (stats && !resting.current) {
      noteFrame(stats, deltaS, gl.domElement.width * gl.domElement.height);
    }
    if (!resting.current) return;
    flashing?.setFlash(false, false);
    if (pass && fade.current < 1) {
      fade.current = Math.min(1, fade.current + (deltaS * 1000) / AO_FADE_MS);
      pass.configuration.intensity = AO_INTENSITY * fade.current;
      invalidate();
      return;
    }
    // Focused on the aircraft; on foot the eye has no one thing to focus on, so no lens. Nor
    // while the scene keeps changing (see `busy`).
    // Nor before a traced picture: the tracer has no lens, and the many frames a blur takes
    // to gather would only be thrown away.
    const eye =
      lens.current.open &&
      !lens.current.walking &&
      !busy.current &&
      !tracedDue.current &&
      camera instanceof ThreePerspectiveCamera
        ? camera
        : null;
    const focus = focusDistance(camera.position, lens.current.targetY, lens.current.standZ);
    // Back in the chain after the camera moved, a frame passes through first: the picture the
    // still fades in over.
    if (!still.gathering && !still.holdsFrame) {
      invalidate();
      return;
    }
    // A frame no one here asked for means something in the scene changed: the still is
    // gathered again, over the picture on screen.
    const again = regatherDue.current || (still.complete && !awaited.current && !exposed.current);
    regatherDue.current = false;
    exposed.current = false;
    if (!still.gathering || again) {
      // Through the lens the picture takes as many frames as its widest blur needs: that of
      // the nearest or of the farthest thing in view, whichever is more out of focus.
      let blurPx = 0;
      if (eye) {
        const { nearest, farthest } = depthRange.measure(gl, scene, eye);
        const heightPx = gl.getDrawingBufferSize(bufferSize).y;
        const radius = lensRadius(eye.fov);
        blurPx = Math.max(
          blurWidthPx(radius, focus, nearest, eye.fov, heightPx),
          blurWidthPx(radius, focus, farthest, eye.fov, heightPx)
        );
      }
      // Gathered again, the new still fades in over the one shown: quickly when nothing is
      // blurred, over the usual frames when the lens's first copies would show.
      const fadeFrames = blurPx > SHARP_BLUR_PX ? STILL_FRAMES : REGATHER_FADE_FRAMES;
      still.start(framesForBlur(blurPx), again, fadeFrames);
    }
    awaited.current = false;
    if (still.complete) {
      if (!flashing) return;
      const missing = ([0, 1] as const).find((index) => !still.hasFlash(index));
      if (missing !== undefined) {
        // Drawn twice: without the flash, then with it (see `StillFramePass`).
        const lit = still.flashLit(missing);
        flashing.setFlash(lit && missing === 0, lit && missing === 1);
        still.captureFlash(missing);
        awaited.current = true;
        invalidate();
        return;
      }
      still.showFlashes(now.beacon, now.strobe);
      return;
    }
    if (camera instanceof ThreePerspectiveCamera) {
      const { x: widthPx, y: heightPx } = gl.getDrawingBufferSize(bufferSize);
      const [x, y] = withinPixel(still.frames);
      camera.setViewOffset(widthPx, heightPx, x, y, widthPx, heightPx);
      if (eye) throughLens(eye, ...onDisc(still.frames, lensRadius(eye.fov)), focus);
    }
    if (!busy.current) lampSampler.current?.(still.frames);
    // A quick picture waits on these frames, and through a lens they are many: say how far.
    if (pictureDue.current && !tracedDue.current) {
      const percent = Math.floor(still.share * 100);
      if (percent !== gatheredPercent.current) {
        gatheredPercent.current = percent;
        onPictureProgress?.({ stage: 'gathering', done: percent / 100 });
      }
    }
    awaited.current = true;
    invalidate();
  });

  useEffect(() => {
    let cancelled = false;
    let built: BuiltAircraft | null = null;
    const askedAt = performance.now();
    void takeAircraft(model, gl.capabilities.getMaxAnisotropy()).then((result) => {
      entryTimeline.mark('aircraftBuilt', { tookMs: performance.now() - askedAt });
      if (cancelled) {
        result.dispose();
        return;
      }
      built = result;
      settledFrames.current = 0;
      setAircraft(result);
      sceneChanged();
      invalidate();
      onReady?.();
    });
    return () => {
      cancelled = true;
      // Out of the scene before its textures are freed: a frame drawn in between would send the
      // freed pictures to the graphics card again, as pictures of no size.
      built?.object.removeFromParent();
      built?.dispose();
      setAircraft(null);
    };
  }, [model, gl, contextsRestored, invalidate, onReady, sceneChanged]);

  // How long each frame holds the window up while the preview comes in (see `entryTiming`):
  // from before anything is updated to after the picture is drawn.
  useEffect(() => {
    let begunAt = 0;
    const stopBefore = addEffect(() => {
      begunAt = performance.now();
    });
    const stopAfter = addAfterEffect(() => {
      if (begunAt > 0) entryTimeline.frame(performance.now() - begunAt);
      begunAt = 0;
    });
    return () => {
      stopBefore();
      stopAfter();
    };
  }, []);

  // The tour is filmed in the dawn's own light: the hall's lamps would wash out its colour.
  const hallLampsOn = !touring && hangarLit;
  const mirrorFloor = touring || floorReflection;
  const lamps = useMemo(
    () => (lightsOn ? buildAircraftLamps(model.lights) : null),
    [lightsOn, model.lights]
  );
  useEffect(() => {
    litLamps.current = lamps;
    lightChanged.current = true;
    sceneChanged();
    invalidate();
    return () => {
      litLamps.current = null;
      lamps?.dispose();
    };
  }, [lamps, sceneChanged, invalidate]);
  useEffect(() => {
    if (aircraft) onMovingControls?.(aircraft.controls);
  }, [aircraft, onMovingControls]);
  // The moving parts go where their controls stand, and the lamps on them go along.
  useEffect(() => {
    if (!aircraft) return;
    aircraft.pose(controls ?? CONTROLS_AT_REST);
    lamps?.carry(aircraft.carriedBy);
    regather();
    invalidate();
  }, [aircraft, lamps, controls, regather, invalidate]);
  // Another livery: its pictures go onto the materials as they are, then a frame is drawn.
  useEffect(() => {
    if (!aircraft) return;
    let live = true;
    void aircraft.repaint(paintedTextures(model.textures, paint)).then(() => {
      if (!live) return;
      sceneChanged();
      invalidate();
    });
    return () => {
      live = false;
    };
  }, [aircraft, model, paint, sceneChanged, invalidate]);
  // A frame at each moment a beacon or a strobe comes on or goes off.
  useEffect(() => {
    if (!lamps?.flashes) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      awaited.current = true;
      invalidate();
      timer = setTimeout(next, flashAt(performance.now() / 1000).forS * 1000 + 1);
    };
    next();
    return () => clearTimeout(timer);
  }, [lamps, invalidate]);
  // The aircraft with its lamps, as one thing to place and to keep out of the room's reflections.
  const parked = useMemo(() => new Group(), []);
  // The cockpit and cabin join it once they are read (see `useAircraftInterior`).
  const [inside, setInside] = useState<BuiltAircraft | null>(null);
  useEffect(() => {
    if (!interior) return;
    let cancelled = false;
    let built: BuiltAircraft | null = null;
    // A cabin is shut in by its own walls: it does not mirror the hall round the aircraft, and
    // its cloth and leather carry no coat of lacquer as the paint outside does.
    void buildAircraft(interior, gl.capabilities.getMaxAnisotropy(), {
      lacquer: false,
      roomReflections: false,
      oneRenderer: true,
    }).then((result) => {
      if (cancelled) {
        result.dispose();
        return;
      }
      built = result;
      result.seeThroughGlass(true);
      parked.add(result.object);
      setInside(result);
    });
    return () => {
      cancelled = true;
      built?.object.removeFromParent();
      built?.dispose();
      setInside(null);
      sceneChanged();
      invalidate();
    };
  }, [interior, gl, contextsRestored, parked, sceneChanged, invalidate]);
  useEffect(() => {
    drawnBuilds.current = [aircraft, inside].filter(
      (built): built is BuiltAircraft => built !== null
    );
  }, [aircraft, inside]);
  useEffect(() => {
    aircraft?.seeThroughGlass(inside !== null);
    sceneChanged();
    invalidate();
  }, [aircraft, inside, sceneChanged, invalidate]);
  useEffect(() => {
    if (!inside) return;
    inside.pose(controls ?? CONTROLS_AT_REST);
    regather();
    invalidate();
  }, [inside, controls, regather, invalidate]);
  useEffect(() => {
    if (!inside || !interior) return;
    let live = true;
    void inside.repaint(paintedTextures(interior.textures, paint)).then(() => {
      if (!live) return;
      sceneChanged();
      invalidate();
    });
    return () => {
      live = false;
    };
  }, [inside, interior, paint, sceneChanged, invalidate]);
  // The add-on parts kept out of sight, outside and in the cabin alike.
  useEffect(() => {
    const hidden = new Set(hiddenParts);
    aircraft?.hide(hidden);
    inside?.hide(hidden);
    sceneChanged();
    invalidate();
  }, [aircraft, inside, hiddenParts, sceneChanged, invalidate]);
  // The pilot's eye point in the hall, facing the nose, and the cabin's length to move about in.
  const seat = useMemo(() => {
    if (!seated || !aircraft || !model.pilotEye) return null;
    parked.updateWorldMatrix(true, false);
    const eye = parked.localToWorld(new Vector3(...model.pilotEye));
    const nose = new Vector3(0, 0, -1).transformDirection(parked.matrixWorld);
    return {
      eye: eye.toArray(),
      heading: Math.atan2(-nose.x, -nose.z),
      reach: model.boundsMax[2] - model.boundsMin[2],
    };
  }, [seated, aircraft, model, parked]);
  useEffect(() => {
    if (!aircraft) return;
    parked.add(aircraft.object);
    return () => void parked.remove(aircraft.object);
  }, [parked, aircraft]);
  useEffect(() => {
    if (!lamps) return;
    parked.add(lamps.object);
    return () => void parked.remove(lamps.object);
  }, [parked, lamps]);

  const [minX, minY, minZ] = model.boundsMin;
  const [maxX, maxY, maxZ] = model.boundsMax;
  // For the developer panel's plan of the scene.
  const planTag = useMemo(
    () => ({ placed: [{ object: 'aircraft', min: [minX, minZ], max: [maxX, maxZ] }] }),
    [minX, minZ, maxX, maxZ]
  );
  const span = maxX - minX;
  const height = maxY - minY;
  const length = maxZ - minZ;
  // The hangar, the lights and the camera all scale from the aircraft's longer side.
  const reach = Math.max(span, length);
  // The soft shading reaches the same share of the space it is seen in: the aircraft from the
  // hall, the cabin's width from the pilot's seat, where the aircraft's would cover the screen.
  const shadedSpace =
    seat && interior ? Math.min(interior.boundsMax[0] - interior.boundsMin[0], reach) : reach;
  const hangar = hangarSizeFor(reach, height);
  // The fuselage, not the fin, is what the camera turns about.
  const targetY = height * 0.3;
  const doorDistance = xplaneHangar
    ? (xplaneHangar.structure.boundsMax[2] - xplaneHangar.structure.boundsMin[2]) / 2
    : null;
  // Out on the ramp: where the aircraft's middle stands along z, its tail clear of the door.
  const rampZ = onRamp && doorDistance !== null ? rampStandZ(doorDistance, length, reach) : null;
  const standZ = rampZ ?? 0;
  // The ball the parked aircraft fits in, for the camera's meter (see `AutoExposure`).
  const subjectBall = useMemo(
    () => ({
      centre: new Vector3(0, height / 2, standZ),
      radius: Math.hypot(span, height, length) / 2,
      turnsAbout: new Vector3(0, targetY, standZ),
    }),
    [span, height, length, targetY, standZ]
  );
  // Opening or closing the lens, or what it focuses on, takes the still picture again.
  useEffect(() => {
    lens.current = { open: depthOfField, walking, targetY, standZ };
    sceneChanged();
    invalidate();
  }, [depthOfField, walking, targetY, standZ, sceneChanged, invalidate]);
  // In X-Plane's hangar the camera stays between the walls, whose steel frames would block it;
  // on the ramp it stays in front of the hangar (see `rampCameraReach`).
  const room = xplaneHangar && rampZ === null ? roomAround(xplaneHangar) : Infinity;
  const maxDistance = Math.min(reach * 1.7, room);
  // The camera may drop below the aircraft's middle, down to knee height, never under the floor.
  const lowestAngle = Math.PI / 2 + Math.asin(Math.max(0, targetY - 0.4) / maxDistance);
  const framing = framingDistance(reach);
  const distance = Math.min(framing, maxDistance);
  const azimuth = toRadians(QUARTER_AZIMUTH);

  // Presets: the camera glides there with the controls let go of, so the two never fight.
  // Outside the door the controls get more room and a narrower swing, kept to the apron.
  const ceiling = xplaneHangar ? xplaneHangar.structure.boundsMax[1] * TRUSS_HEIGHT_SHARE : null;
  const cameraFrame: CameraFrame = useMemo(
    () => ({
      distance,
      framing,
      eyeHeight: EYE_HEIGHT,
      targetY,
      steepestPhi: STEEPEST_PHI,
      ceiling,
      doorDistance,
    }),
    [distance, framing, targetY, ceiling, doorDistance]
  );
  const outsideAt = outsideRadius(cameraFrame);
  // On the apron the camera stays below the roof, which is built to be seen from inside only.
  const steepestOutside =
    outsideAt !== null && ceiling !== null
      ? Math.max(STEEPEST_PHI, steepestUnder(ceiling, targetY, outsideAt * OUTSIDE_STEP_BACK))
      : STEEPEST_PHI;
  // On foot: the floor between the walls, and the aircraft to walk round.
  const walkable = useMemo(() => {
    const [width, depth] = xplaneHangar
      ? [
          xplaneHangar.structure.boundsMax[0] - xplaneHangar.structure.boundsMin[0],
          xplaneHangar.structure.boundsMax[2] - xplaneHangar.structure.boundsMin[2],
        ]
      : [hangar.width, hangar.depth];
    return { halfWidth: width / 2 - WALL_STANDOFF, halfDepth: depth / 2 - WALL_STANDOFF };
  }, [xplaneHangar, hangar.width, hangar.depth]);
  // What stands round the aircraft, and the door out onto the apron (X-Plane's hangar only).
  const [standing, setStanding] = useState<HangarStanding | null>(null);
  const [walkedOut, setWalkedOut] = useState(false);
  // The walker's hand torch. Once lit it stays in the scene, dimmed when out, so that the
  // shaders are built for it once.
  const [torch, setTorch] = useState<'never' | 'out' | 'lit'>('never');
  const toggleTorch = useCallback(() => {
    setTorch((now) => (now === 'lit' ? 'out' : 'lit'));
    sceneChanged();
  }, [sceneChanged]);
  const obstacles = useMemo(
    () => [...(aircraft ? [aircraft.object] : []), ...(standing?.obstacles ?? [])],
    [aircraft, standing]
  );
  const walkApron = useMemo(
    () =>
      standing && {
        doorLeft: standing.doorway.left,
        doorRight: standing.doorway.right,
        open: doorOpen,
        wall: 2 * WALL_STANDOFF,
        reach: APRON_REACH - APRON_EDGE_STANDOFF,
        halfWidth: APRON_WALK_HALF_WIDTH,
      },
    [standing, doorOpen]
  );
  // Where the last glide ended. The controls are let go of for the whole glide and taken up
  // again only once their limits for the place arrived at are in force.
  const [stand, setStand] = useState({ outside: false, arrivals: 0 });
  // Put out on the ramp or back in the hall: the camera is no longer out on the apron.
  const [placedAt, setPlacedAt] = useState(rampZ);
  if (placedAt !== rampZ) {
    setPlacedAt(rampZ);
    setStand((last) => ({ outside: false, arrivals: last.arrivals + 1 }));
  }
  const { outside } = stand;
  useEffect(() => {
    skyGetsIn.current = !xplaneHangar || doorOpen || outside || walkedOut || rampZ !== null;
  }, [xplaneHangar, doorOpen, outside, walkedOut, rampZ]);
  // On the ramp the camera may stand as far off as anywhere, except back towards the hangar,
  // where it stops short of the front wall.
  const towardsCamera = useMemo(() => new Vector3(), []);
  useFrame(({ camera }) => {
    if (rampZ === null || doorDistance === null || walking) return;
    const { controls } = getState();
    if (!controls || !('maxDistance' in controls)) return;
    towardsCamera
      .set(camera.position.x, camera.position.y - targetY, camera.position.z - standZ)
      .normalize();
    (controls as { maxDistance: number }).maxDistance = rampCameraReach(
      towardsCamera,
      standZ,
      doorDistance,
      maxDistance
    );
  });
  // The lens: the pilot's own when one is set, or the one that keeps the whole aircraft in view
  // from where the camera stands, wider inside a hall too small to step back in.
  const lensAt = (onApron: boolean): Degrees =>
    chosenLens ?? lensToFrame(framing, onApron && outsideAt !== null ? outsideAt : distance);
  const fieldOfView = lensAt(outside);
  // A change of lens takes the still picture again.
  useEffect(() => {
    sceneChanged();
    invalidate();
  }, [fieldOfView, sceneChanged, invalidate]);
  useEffect(() => {
    const { controls } = getState();
    if (controls && 'enabled' in controls) controls.enabled = true;
  }, [stand, getState]);
  const glide = useRef<{
    from: CameraPose;
    to: CameraPose;
    /** The lens turns with the glide, so it never jumps on arrival. */
    lens: { from: Degrees; to: Degrees };
    elapsedS: Seconds;
  } | null>(null);
  const glideTo = useRef<CameraPreset | null>(null);
  const target = useMemo(() => new Vector3(), []);
  const offset = useMemo(() => new Vector3(), []);
  const spherical = useMemo(() => new Spherical(), []);
  const request = view?.request;
  const preset = view?.preset;
  useEffect(() => {
    if (request === undefined || !preset) return;
    const { camera, controls } = getState();
    target.set(0, targetY, standZ);
    spherical.setFromVector3(offset.copy(camera.position).sub(target));
    const to = presetPose(preset, cameraFrame);
    glide.current = {
      from: { theta: spherical.theta, phi: spherical.phi, radius: spherical.radius },
      to,
      lens: {
        from: (camera as ThreePerspectiveCamera).fov,
        to: lensAt(preset === 'outside'),
      },
      elapsedS: 0,
    };
    glideTo.current = preset;
    if (controls && 'enabled' in controls) controls.enabled = false;
    invalidate();
    // Only a new request starts a glide: the frame changing under it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  // Put out on the ramp or back in the hall: the camera is set at once on the quarter view of
  // where the aircraft now stands, as a cut, never a glide across the apron.
  const firstPlacing = useRef(true);
  useLayoutEffect(() => {
    if (firstPlacing.current) {
      firstPlacing.current = false;
      return;
    }
    const { camera, controls } = getState();
    glide.current = null;
    target.set(0, targetY, standZ);
    const pose = presetPose('quarter', cameraFrame);
    spherical.set(pose.radius, pose.phi, pose.theta);
    camera.position.setFromSpherical(spherical).add(target);
    camera.lookAt(target);
    if (controls && 'target' in controls && 'update' in controls) {
      (controls as { target: Vector3 }).target.copy(target);
      (controls as { update: () => void }).update();
    }
    sceneChanged();
    invalidate();
    // Only a new place moves the camera: the frame changing under it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rampZ]);
  useFrame((state, deltaS) => {
    const move = glide.current;
    if (!move) return;
    move.elapsedS += deltaS;
    const done = move.elapsedS >= GLIDE_S;
    const share = done ? 1 : move.elapsedS / GLIDE_S;
    const pose = done ? move.to : poseBetween(move.from, move.to, share);
    const eye = state.camera as ThreePerspectiveCamera;
    eye.fov = move.lens.from + (move.lens.to - move.lens.from) * smoothstep(share);
    eye.updateProjectionMatrix();
    target.set(0, targetY, standZ);
    spherical.set(pose.radius, pose.phi, pose.theta);
    state.camera.position.setFromSpherical(spherical).add(target);
    state.camera.lookAt(target);
    sceneChanged();
    invalidate();
    if (!done) return;
    glide.current = null;
    const arrivedOutside = glideTo.current === 'outside' && outsideAt !== null;
    setStand((last) => ({ outside: arrivedOutside, arrivals: last.arrivals + 1 }));
  });

  // The tour (see `tourActs`). The controls are let go of while it runs. Each act's light is set
  // in the dark: the picture goes black, the hall is lit for the act, the exposure is taken once
  // the light has settled and held, as a film camera's stop is, and the act comes up from
  // black. Called off, it goes dark, hands the pilot's own view and light back, and comes back.
  const tourRun = useRef<{
    /** Planned once the picture is dark: the rays the planning takes hold the window up. */
    acts: TourAct[] | null;
    /** The act being set or filmed; `acts.length` while going back to the pilot's view. */
    act: number;
    phase: 'darkening' | 'warming' | 'setting' | 'rolling' | 'returning';
    /** How long the tour has been in this phase, and how many frames. */
    inPhaseS: Seconds;
    frames: number;
    /** How dark the picture was as it began to darken. */
    from: number;
    /** The act's exposure has been asked for (see `AutoExposure`'s `snapRef`). */
    metered: boolean;
    /** When, into the phase, the exposure was asked for. */
    meteredAtS: Seconds;
    /** The act's key, set a stop over the hall's light once its exposure is taken. */
    key: Lux;
    /** A shot has moved parts away from the pilot's controls. */
    posed: boolean;
    /** The shot whose line is playing, and where in the act that shot begins and ends. */
    speaking: string | null;
    lineFromS: Seconds;
    lineToS: Seconds;
    /** When, on the wall clock, that line began; null for a shot with no line. */
    lineStartedMs: number | null;
    /** The warm-up in the dark (see `warming`): the textures to send and how many have gone. */
    textures: Texture[] | null;
    sent: number;
    compiled: 'no' | 'going' | 'done';
    /** The shot whose opening frame is drawn next, unseen, before the film rolls. */
    rehearsed: number;
    /** The last progress told, so it is told once per step and not once per frame. */
    told: string;
  } | null>(null);
  // The cockpit and cabin asked for but not yet built: the film waits for them in the dark, so
  // they never join the scene in the middle of a shot.
  const insideDue = useRef(false);
  useEffect(() => {
    insideDue.current = Boolean(interior) && inside === null;
  }, [interior, inside]);
  const rig = useMemo(() => createStudioRig(), []);
  useEffect(() => () => rig.dispose(), [rig]);
  // The rig joins the scene with the first tour and stays, dark, so its shaders are built once.
  const [rigUsed, setRigUsed] = useState(false);
  const exposureHold = useRef(false);
  const snapExposure = useRef(false);
  const exposureBias = useRef(1);
  const hallSettled = useRef(true);
  const rigEye = useMemo(() => new Vector3(), []);
  const rigSubject = useMemo(() => new Vector3(), []);
  // The whole picture in place (see `onSettled`): told after a few frames in a row with nothing
  // left to arrive, and drawn for until then, since frames are otherwise only drawn on demand.
  const [apronBuilt, setApronBuilt] = useState(false);
  const noteApronBuilt = useCallback(() => {
    setApronBuilt(true);
    onSceneryBuilt?.();
  }, [onSceneryBuilt]);
  useFrame(() => {
    if (!aircraft || settledFrames.current >= SETTLED_FRAMES) return;
    const inPlace = hallSettled.current && (!sceneryDue || apronBuilt) && !insideDue.current;
    settledFrames.current = inPlace ? settledFrames.current + 1 : 0;
    if (settledFrames.current >= SETTLED_FRAMES) onSettled?.();
    else invalidate();
  });
  const tourRequest = tour?.request;
  if (tourRequest !== undefined && !rigUsed) setRigUsed(true);
  // Called off: back to the pilot's view through black, unless already on the way.
  const callOffTour = useCallback(() => {
    const run = tourRun.current;
    if (run && run.act < (run.acts?.length ?? Infinity)) {
      run.act = run.acts?.length ?? 0;
      run.acts ??= [];
      run.phase = 'darkening';
      run.from = Number(curtainRef.current?.style.opacity) || 0;
      run.inPhaseS = 0;
    }
    invalidate();
  }, [curtainRef, invalidate]);
  // Another aircraft chosen mid-tour: the film was planned on this one, so it stops.
  useEffect(() => () => callOffTour(), [model, callOffTour]);
  useEffect(() => {
    if (tourRequest === undefined) {
      callOffTour();
      return;
    }
    if (!aircraft) return;
    glide.current = null;
    tourRun.current = {
      acts: null,
      act: 0,
      phase: 'darkening',
      inPhaseS: 0,
      frames: 0,
      from: Number(curtainRef.current?.style.opacity) || 0,
      metered: false,
      meteredAtS: 0,
      key: 0,
      posed: false,
      speaking: null,
      lineFromS: 0,
      lineToS: 0,
      lineStartedMs: null,
      textures: null,
      sent: 0,
      compiled: 'no',
      rehearsed: 0,
      told: '',
    };
    const { controls } = getState();
    if (controls && 'enabled' in controls) controls.enabled = false;
    invalidate();
    // Only a new request starts a tour: the frame changing under it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourRequest]);
  useFrame((state, deltaS) => {
    const run = tourRun.current;
    if (!run || !aircraft) return;
    const stepS = Math.min(deltaS, TOUR_STEP_LIMIT_S);
    const eye = state.camera as ThreePerspectiveCamera;
    const darken = (dark: number) => {
      if (curtainRef.current) curtainRef.current.style.opacity = String(dark);
    };
    const frameAt = (position: TourPoint, look: TourPoint, lens: Degrees) => {
      eye.position.set(...position);
      eye.lookAt(...look);
      eye.fov = lens;
      eye.updateProjectionMatrix();
    };
    const light = (subject: TourPoint, size: Meters, share: number) =>
      rig.aim(rigEye.copy(eye.position), rigSubject.set(...subject), size, share * run.key);
    // The pilot's own view, where the last act ends and where a tour called off goes back to.
    const handBack = () => {
      const pose = presetPose('quarter', cameraFrame);
      target.set(0, targetY, 0);
      spherical.set(pose.radius, pose.phi, pose.theta);
      eye.position.setFromSpherical(spherical).add(target);
      frameAt(eye.position.toArray(), [0, targetY, 0], lensAt(false));
    };
    // A shot's moving parts over the pilot's own controls; none puts the pilot's back.
    const pose = (parts: Partial<ControlShares> | null) => {
      const shares = { ...(controls ?? CONTROLS_AT_REST), ...parts };
      aircraft.pose(shares);
      inside?.pose(shares);
      lamps?.carry(aircraft.carriedBy);
      run.posed = parts !== null;
    };
    if (run.posed && run.phase !== 'rolling') pose(null);
    const voice = tour?.voice ?? null;
    // Each shot speaks its own line from its first frame; out of the film, nothing is said.
    const speak = (id: string | null) => {
      if (id === run.speaking) return;
      hushVoice(voice);
      run.speaking = id;
      const line = id === null ? undefined : voice?.get(id);
      if (line && id !== null) playLine(line, id);
      onTourLine?.(line ? id : null);
    };
    if (run.phase !== 'rolling') speak(null);
    const tell = (stage: TourProgress['stage'] | null, share: number | null = null) => {
      const percent = share === null ? null : Math.round(share * 100);
      const told = `${stage}:${percent}`;
      if (told === run.told) return;
      run.told = told;
      onTourProgress?.(
        stage === null ? null : { stage, share: percent === null ? null : percent / 100 }
      );
    };
    const enter = (phase: typeof run.phase) => {
      run.phase = phase;
      run.inPhaseS = 0;
      run.frames = 0;
    };
    // Sets the next act's light and its opening frame, in the dark.
    const setAct = () => {
      enter('setting');
      run.metered = false;
      const act = run.acts?.[run.act];
      setTourLook(act ? act.look : null);
      exposureHold.current = act !== undefined;
      exposureBias.current = act ? TOUR_EXPOSURE : 1;
      const opening = act?.shots[0]?.at(0);
      if (opening) {
        frameAt(opening.position, opening.look, opening.lens);
        // Dark while the hall's light is metered: the key is set from that reading.
        light(opening.subject, opening.subjectSize, 0);
      } else {
        handBack();
        light([0, targetY, 0], reach, 0);
        // The pilot's door, lights and ramp come back now, in the dark, never over the picture.
        onTourWrap?.();
      }
    };
    const finish = () => {
      tourRun.current = null;
      onTourProgress?.(null);
      onTourLine?.(null);
      darken(0);
      setTourLook(null);
      exposureHold.current = false;
      exposureBias.current = 1;
      lightChanged.current = true;
      light([0, targetY, 0], reach, 0);
      setStand((last) => ({ outside: false, arrivals: last.arrivals + 1 }));
      onTourEnd?.();
    };
    sceneChanged();
    invalidate();
    run.inPhaseS += stepS;
    run.frames += 1;
    const acts = run.acts;

    if (run.phase === 'darkening') {
      const dark = run.from + (1 - run.from) * smoothstep(run.inPhaseS / TOUR_FADE_S);
      darken(dark);
      if (!acts) tell('preparing', 0);
      if (dark < 1) return;
      if (!acts) {
        const offset: TourPoint = [-(minX + maxX) / 2, -minY, -(minZ + maxZ) / 2];
        const spokenFor = lineLengths(voice);
        const finaleLine = spokenFor.finale;
        const end = presetPose('quarter', cameraFrame);
        run.acts = tourActs(
          {
            subjects: findTourSubjects(aircraft.object, model, offset),
            aspect: state.size.width / Math.max(1, state.size.height),
            orbit: {
              target: [0, targetY, 0],
              radius: end.radius,
              phi: end.phi,
              endTheta: end.theta,
              lens: lensAt(false),
            },
            halfWidth: walkable.halfWidth,
            halfDepth: walkable.halfDepth,
            ceiling: ceiling ?? hangar.height,
          },
          clearViewPast(aircraft.object),
          tour?.script ? scriptPlans(tour.script, offset, spokenFor) : undefined,
          finaleLine === undefined ? undefined : finaleLine + VOICE_AIR_S
        );
        enter('warming');
        return;
      }
      setAct();
      return;
    }

    // Everything the film will show made ready while the picture is black, so no shot stops on
    // it: the cockpit and cabin built, every texture on the graphics card, every surface's shader
    // compiled, and each shot's opening frame drawn once unseen. Given up on after a while: a
    // film that stutters is better than one that never starts.
    if (run.phase === 'warming') {
      darken(1);
      const done = () => {
        run.textures = null;
        setAct();
      };
      if (run.inPhaseS >= WARM_MOST_S) {
        done();
        return;
      }
      if (insideDue.current) return;
      run.textures ??= sceneTextures(state.scene);
      const shotCount = run.acts?.reduce((count, act) => count + act.shots.length, 0) ?? 0;
      tell(
        'preparing',
        run.sent < run.textures.length
          ? (WARM_TEXTURES_SHARE * run.sent) / run.textures.length
          : run.compiled !== 'done'
            ? WARM_TEXTURES_SHARE
            : WARM_SHADERS_SHARE +
              ((1 - WARM_SHADERS_SHARE) * run.rehearsed) / Math.max(1, shotCount)
      );
      if (run.sent < run.textures.length) {
        run.sent = sendSome(
          run.textures,
          run.sent,
          (texture) => state.gl.initTexture(texture),
          WARM_SLICE_MS
        );
        return;
      }
      if (run.compiled === 'no') {
        run.compiled = 'going';
        void state.gl
          .compileAsync(state.scene, eye)
          .catch(() => undefined)
          .finally(() => {
            run.compiled = 'done';
            invalidate();
          });
        return;
      }
      if (run.compiled === 'going') return;
      const shots = run.acts?.flatMap((act) => act.shots) ?? [];
      const shot = shots[run.rehearsed];
      if (shot) {
        const opening = shot.at(0);
        frameAt(opening.position, opening.look, opening.lens);
        light(opening.subject, opening.subjectSize, 1);
        run.rehearsed += 1;
        return;
      }
      done();
      return;
    }

    if (run.phase === 'setting') {
      darken(1);
      const handingBack = run.act >= (acts?.length ?? 0);
      // Before the first act the bar is full; between acts the dark is short and says nothing.
      if (handingBack) tell('returning');
      else if (run.act === 0) tell('preparing', 1);
      const least = handingBack ? RETURN_LEAST_S : SETTING_LEAST_S;
      const most = handingBack ? RETURN_MOST_S : SETTING_MOST_S;
      const settled = run.inPhaseS >= least && run.frames >= 3 && hallSettled.current;
      if (!run.metered && (settled || run.inPhaseS >= most)) {
        snapExposure.current = true;
        run.metered = true;
        run.meteredAtS = run.inPhaseS;
      } else if (
        run.metered &&
        (!snapExposure.current || run.inPhaseS - run.meteredAtS >= SETTING_MOST_S)
      ) {
        snapExposure.current = false;
        // The key is set against the hall's light, as metered before the film's stop is taken off.
        run.key = KEY_OVER_HALL * incidentForExposure(state.gl.toneMappingExposure / TOUR_EXPOSURE);
        enter(run.act < (acts?.length ?? 0) ? 'rolling' : 'returning');
      }
      return;
    }

    if (run.phase === 'returning') {
      tell(null);
      darken(1 - smoothstep(run.inPhaseS / TOUR_FADE_S));
      if (run.inPhaseS >= TOUR_FADE_S) finish();
      return;
    }

    const act = acts?.[run.act];
    // The voice sets the pace: from the moment a shot's line starts, its shot runs on the wall
    // clock, so a frame the window takes seconds over (textures arriving, a slow graphics card)
    // never holds the shot on after its line, whether the line is still playing or has ended.
    if (act && run.lineStartedMs !== null) {
      const sinceLineS = (performance.now() - run.lineStartedMs) / 1000;
      run.inPhaseS = inStepWithLine(run.inPhaseS, run.lineFromS, sinceLineS, run.lineToS);
    }
    // The last act goes to black too: the pilot's own hangar is set again in the dark, as the
    // light between two acts is, and the pilot's view comes up out of it (see `returning`).
    const moment = act ? actAt(act, run.inPhaseS, true) : null;
    if (!moment) {
      run.act += 1;
      setAct();
      return;
    }
    tell(null);
    const { frame } = moment;
    const shotId = act?.shots[moment.shot]?.id ?? null;
    if (act && shotId !== run.speaking) {
      run.lineFromS = shotStart(act, moment.shot);
      run.lineToS = run.lineFromS + (act.shots[moment.shot]?.durationS ?? 0);
      run.lineStartedMs = shotId !== null && voice?.has(shotId) ? performance.now() : null;
    }
    speak(shotId);
    if (frame.parts || run.posed) pose(frame.parts);
    frameAt(frame.position, frame.look, frame.lens);
    light(frame.subject, frame.subjectSize, frame.rig);
    darken(moment.dark);
  });

  return (
    <>
      <PerspectiveCamera
        makeDefault
        layers-mask={VIEW_LAYERS}
        fov={walking ? WALKING_FIELD_OF_VIEW : fieldOfView}
        near={walking ? WALKING_NEAR : reach * 0.02}
        far={Math.max(reach * 12, SCENERY_REACH)}
        position={[Math.sin(azimuth) * distance, EYE_HEIGHT, standZ - Math.cos(azimuth) * distance]}
      />
      {walking && (
        <WalkAround
          obstacles={obstacles}
          halfWidth={walkable.halfWidth}
          halfDepth={walkable.halfDepth}
          apron={walkApron ?? undefined}
          onOutside={setWalkedOut}
          onTorch={toggleTorch}
          onMoved={sceneChanged}
          seat={seat ?? undefined}
          locked={takingPicture && Boolean(picture?.traced)}
        />
      )}
      {xplaneHangar && (
        <LibrarySky
          sun={sky.sunDirection}
          visibility={touring ? CLEAR_VISIBILITY : (visibility ?? CLEAR_VISIBILITY)}
          onMeasured={setClear}
        />
      )}
      {torch !== 'never' && <HandTorchLight on={walking && torch === 'lit'} />}
      {rigUsed && rig.objects.map((lamp) => <primitive key={lamp.uuid} object={lamp} />)}
      {!walking && (
        <OrbitControls
          makeDefault
          onChange={orbitMoved}
          enablePan={false}
          target={[0, targetY, standZ]}
          minDistance={
            outside && doorDistance !== null
              ? doorDistance + DOOR_CLEARANCE
              : Math.min(reach * 0.35, maxDistance / 2)
          }
          maxDistance={outside && outsideAt !== null ? outsideAt * OUTSIDE_STEP_BACK : maxDistance}
          minAzimuthAngle={outside ? Math.PI - OUTSIDE_SWING : -Infinity}
          maxAzimuthAngle={outside ? -Math.PI + OUTSIDE_SWING : Infinity}
          minPolarAngle={outside ? steepestOutside : STEEPEST_PHI}
          maxPolarAngle={outside ? Math.PI / 2 : lowestAngle}
        />
      )}

      {/* The hangar's surface scans load on their own; the aircraft does not wait for them. */}
      {xplaneHangar ? (
        <XPlaneHangar
          scene={xplaneHangar}
          doorOpen={doorOpen}
          lampsOn={hallLampsOn}
          captureHeight={targetY}
          aircraft={aircraft ? parked : null}
          lampSampler={lampSampler}
          aircraftBeams={lamps?.beams ?? null}
          lampShadows={lampsShadowAircraft(hallLampsOn, rampZ !== null)}
          apron={apron}
          shellShown={outside || walkedOut || rampZ !== null}
          ramp={rampZ === null ? null : { z: rampZ, length, span }}
          onStanding={setStanding}
          onApronBuilt={noteApronBuilt}
          floorReflection={mirrorFloor && parts.floorMirror}
          sky={sky}
          wet={wetApron && !touring}
          air={air}
          frozen={resting}
          held={takingPicture}
          onChanged={regather}
          onLampsMoved={sceneChanged}
          lightChanged={lightChanged}
          settledRef={hallSettled}
        />
      ) : (
        <Suspense fallback={null}>
          <Hangar {...hangar} />
          {/* The stand-in's lamps are lit panels that throw no shadow: the aircraft's is baked,
              once the hall is in the scene and again for each aircraft (see `FloorShadow`). */}
          {aircraft && <FloorShadow key={aircraft.object.uuid} reach={reach} />}
        </Suspense>
      )}

      {aircraft && (
        <>
          {/* Centred on the hangar's lead-in line, wheels on the floor. */}
          <primitive
            object={parked}
            userData={planTag}
            position={[-(minX + maxX) / 2, -minY, standZ - (minZ + maxZ) / 2]}
          />
        </>
      )}

      <AutoExposure
        dueRef={lightChanged}
        glare={lensGlare}
        subject={aircraft ? parked : null}
        around={subjectBall}
        onChanged={exposureChanged}
        holdRef={exposureHold}
        snapRef={snapExposure}
        biasRef={exposureBias}
      />
      {probed && <FrameProbe onMoving={sceneChanged} />}
      {/* Over the finished picture, after the effect chain: see `BalanceOverlay`. */}
      {aircraft && balance && model.restPitch !== undefined && (
        <BalanceOverlay
          marks={balance.marks}
          labels={balance.labels}
          skin={aircraft.object}
          subject={parked}
          pitch={model.restPitch}
          floorY={model.boundsMin[1]}
          length={model.boundsMax[2] - model.boundsMin[2]}
        />
      )}
      <EffectComposer ref={effects} multisampling={EDGE_SAMPLES} enableNormalPass={false}>
        {/* First, so that no effect reads a pixel that is not a number (see `HeldLightPass`). */}
        <primitive object={held} />
        {/* Soft shading in the gear bays and wing roots: the costliest effect, so only at rest. */}
        {parts.occlusion && (
          <N8AO
            ref={occlusion}
            halfRes
            aoRadius={shadedSpace * AO_REACH_SHARE}
            distanceFalloff={1}
            intensity={AO_INTENSITY}
            quality={AO_QUALITY.toLowerCase() as Lowercase<typeof AO_QUALITY>}
          />
        )}
        {/* The lens's own glare: a little of all the light, spread round where it falls, so that
            only what is far brighter than its surroundings (a lamp, the sun) shows a halo. */}
        {parts.glare && (
          <Bloom
            ref={lensGlare}
            mipmapBlur
            luminanceThreshold={0}
            luminanceSmoothing={0}
            intensity={LENS_GLARE}
          />
        )}
        {/* The still picture is gathered from the light as it falls, before the camera's
            exposure, white balance and tone curve: those then move without the frames being
            gathered again, so the picture stays put while the exposure settles. */}
        <primitive object={still} />
        {/* The camera's white balance, then its tone curve. */}
        <primitive object={whiteBalance} />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
        <Vignette offset={0.25} darkness={0.5} />
      </EffectComposer>
    </>
  );
}

/**
 * The aircraft parked in a hangar, turned with the mouse. Draws only when something changes, so an
 * idle preview costs nothing.
 */
export default function Aircraft3DView(props: Aircraft3DViewProps) {
  // The canvas takes its pixel ratio as a prop and applies it again on every render, so the
  // budget is worked out here, from the size of the frame the canvas fills.
  const frame = useRef<HTMLDivElement>(null);
  const curtain = useRef<HTMLDivElement>(null);
  const { highDetail = false, picture, onPicture } = props;
  const [size, setSize] = useState({ widthPx: 1, heightPx: 1 });
  // Turning, the view is drawn coarser and comes back sharp once it rests (see `pixelRatioFor`).
  const [moving, setMoving] = useState(false);
  // A picture is drawn at its own pixel ratio, then the preview goes back to its budget.
  const [takingPicture, setTakingPicture] = useState(false);
  const [pictureAsked, setPictureAsked] = useState(picture?.request);
  if (picture?.request !== pictureAsked) {
    setPictureAsked(picture?.request);
    setTakingPicture(true);
  }
  const pictureTaken = useCallback(
    (png: Blob | null) => {
      setTakingPicture(false);
      onPicture?.(png);
    },
    [onPicture]
  );
  // A traced picture is drawn by the tracer at its own size: the canvas only lends it the sky
  // behind, so it is given that size and no more.
  const pixelRatio = takingPicture
    ? picture?.traced
      ? TRACE_LONG_SIDE_PX[picture.traced.size] / Math.max(1, size.widthPx, size.heightPx)
      : pictureRatioFor(size.widthPx, size.heightPx, picture?.size ?? DEFAULT_PICTURE_SIZE)
    : pixelRatioFor(
        size.widthPx,
        size.heightPx,
        window.devicePixelRatio,
        highDetail,
        // A tour is watched as it moves: it keeps the full picture throughout.
        moving && !props.tour
      );
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const fit = () => setSize({ widthPx: element.clientWidth, heightPx: element.clientHeight });
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frame} className="relative h-full w-full">
      <Canvas
        frameloop={FRAME_LOOP}
        shadows={SHADOW_KIND}
        dpr={pixelRatio}
        gl={GL_OPTIONS}
        className="h-full w-full"
      >
        <Scene
          {...props}
          onPicture={pictureTaken}
          takingPicture={takingPicture}
          curtainRef={curtain}
          onMovingChange={setMoving}
        />
      </Canvas>
      {/* A tour's cuts dip through black (see `tourAt`). */}
      <div ref={curtain} className="pointer-events-none absolute inset-0 bg-black opacity-0" />
    </div>
  );
}
