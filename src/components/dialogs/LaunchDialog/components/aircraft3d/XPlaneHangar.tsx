import {
  type RefObject,
  Suspense,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  CubeCamera,
  HalfFloatType,
  type Object3D,
  PMREMGenerator,
  Plane,
  type SpotLight,
  Vector3,
  WebGLCubeRenderTarget,
  type WebGLRenderTarget,
} from 'three';
import { type ParkedShape, planRampEquipment } from '@/lib/aircraftModel/rampEquipment';
import { useRampEquipment } from '@/queries';
import type { AircraftModel, HangarScene } from '@/types/aircraftModel';
import type { Meters, Milliseconds, Seconds } from '@/types/units';
import { ConcreteFloor } from './ConcreteFloor';
import { createAir, setAir } from './airFog';
import { type BuiltApron, buildApron } from './apronScenery';
import { type BuiltHangar, HANGAR_SKY, LOWEST_DRAWN } from './buildHangar';
import { createCubeStrip } from './cubeStrip';
import { entryTimeline } from './entryTiming';
import { floorMirrorShown } from './floorMirror';
import { type LightBox, createHallLight, hideSurfaces } from './hallLight';
import { MOST_ANISOTROPY, keptApron, keptHangar } from './keptScene';
import { meanRadiance } from './metering';
import { type Doorway, type OutsideAir, STILL_AIR, outdoorLampsOn } from './outdoors';
import { rampClearGround, rampLightBox, shadowDepth, shapeMoved } from './ramp';
import { clearReflectionRoom, setReflectionRoom } from './roomReflections';
import { type SkyLook, luma } from './skyLook';
import { setWhiteBalance } from './whiteBalance';

/** The most the outdoors moves on between two frames. */
const MOST_OUTSIDE_STEP_S: Seconds = 0.1;
/** How often the view is drawn for a turning beacon or a flashing lamp: 30 times a second. */
const MOVING_LAMP_FRAME_MS: Milliseconds = 33;
/** How long the door takes to run from shut to open. */
const DOOR_TRAVEL_S: Seconds = 3;
/** Side of each face of the reflection capture, in pixels. */
const REFLECTION_PX = 256;
/** While the door moves, the reflections are taken again every this many frames. */
const REFLECTION_EVERY = 6;
/** The haze's colour is read again at most this often while the door moves. */
const METER_EVERY_MS: Milliseconds = 200;
/**
 * Probes that look at the hall again in one frame after its light changed (see `createHallLight`):
 * each costs six small views of the hall.
 */
const PROBES_A_FRAME = 4;
const SCENE_BACKGROUND = 'background';
/** Probes along the hall and the ramp together, which are twice the hall's length or more. */
const RAMP_PROBES_ALONG = 12;
/** The aircraft's shadow on the ramp lies this far over the concrete, to be drawn over it. */
const RAMP_SHADOW_LIFT: Meters = 0.02;
/** Side of each face of the view of the hall its haze takes its colour from, in pixels. */
const METER_PX = 8;

/** What a person on foot has to walk round, and the door they can walk out through. */
export interface HangarStanding {
  obstacles: Object3D[];
  doorway: Doorway;
}

interface XPlaneHangarProps {
  scene: HangarScene;
  doorOpen: boolean;
  /** The hall's own lamps are on. */
  lampsOn?: boolean;
  /** Where the reflections are taken from: about the middle of the fuselage. */
  captureHeight: Meters;
  /** Left out of the reflections, with its own lamps: the aircraft does not mirror itself. */
  aircraft: Object3D | null;
  /** Filled with the hangar's lamp sampler (see `BuiltHangar.sampleLamps`) while it stands. */
  lampSampler?: { current: ((sample: number | null) => void) | null };
  /** The hour outside, and whether the apron is wet (dry when left out). */
  sky: SkyLook;
  wet?: boolean;
  /** The wind, rain and snow outside; still and dry when left out. */
  air?: OutsideAir;
  /**
   * True while the view rests and its still picture is gathered: what moves outside holds
   * still then, as in a photograph, so the frames gathered agree.
   */
  frozen?: RefObject<boolean>;
  /** A picture is being taken: the lamps outside stay as they are, or it would never settle. */
  held?: boolean;
  /** The lamps shadow the aircraft itself (see `BuiltHangar.setLampShadows`). */
  lampShadows?: boolean;
  /** What stands outside on the apron (see `buildApron`); it arrives after the hall. */
  apron?: AircraftModel | null;
  /** The outer walls and roof are shown: the camera stands out on the apron. */
  shellShown?: boolean;
  /**
   * The aircraft stands out on the ramp, in front of the open door (see `rampStandZ`): where
   * its middle is along z, its length and span, and where it meets the ground (in the scene's
   * frame), which the ground equipment is set round. Left out, it stands in the hall.
   */
  ramp?: { z: Meters; length: Meters; span: Meters; shape: ParkedShape | null } | null;
  /** Told what stands in and around the hall and where its door is, once built; null when gone. */
  onStanding?: (standing: HangarStanding | null) => void;
  /** The aircraft's landing and taxi lights while they are lit: they reach the apron too. */
  aircraftBeams?: SpotLight[] | null;
  /** The floor mirrors the aircraft (see `ConcreteFloor`). */
  floorReflection?: boolean;
  /** Called on every frame in which the hall's light or door changed. */
  onChanged?: () => void;
  /** Set when the light changed, for the camera's exposure to be metered again. */
  lightChanged?: { current: boolean };
  /**
   * Kept up to date with whether the hall's light has settled since it last changed (the lamps,
   * the door, the aircraft's beams): a film cuts to a new light only once it has.
   */
  settledRef?: { current: boolean };
}

function easeInOut(x: number): number {
  return x * x * (3 - 2 * x);
}

/**
 * X-Plane's own hangar around the aircraft, lit by its own lamps. What the aircraft mirrors is
 * the lit hall itself, photographed into a reflection map from where the fuselage is: once when
 * the hall is ready, and again as the door moves. Taking it twice lets the first one light the
 * second, which stands in for the light the walls bounce back.
 */
export const XPlaneHangar = memo(function XPlaneHangar({
  scene,
  doorOpen,
  lampsOn = true,
  captureHeight,
  aircraft,
  lampSampler,
  lampShadows = false,
  apron,
  shellShown = false,
  ramp = null,
  onStanding,
  aircraftBeams = null,
  floorReflection = false,
  sky,
  wet = false,
  air = STILL_AIR,
  frozen,
  held = false,
  onChanged,
  lightChanged,
  settledRef,
}: XPlaneHangarProps) {
  const gl = useThree((state) => state.gl);
  const world = useThree((state) => state.scene);
  // Where the aircraft stands along z, and the reflections and the meter are taken from.
  const rampZ = ramp?.z ?? null;
  const standZ = rampZ ?? 0;
  const invalidate = useThree((state) => state.invalidate);
  const [hangar, setHangar] = useState<BuiltHangar | null>(null);

  useEffect(() => {
    let cancelled = false;
    const askedAt = performance.now();
    // Built once for the session and kept (see `keptHangar`): nothing here frees it.
    void keptHangar(scene).then((result) => {
      entryTimeline.mark('hangarBuilt', { tookMs: performance.now() - askedAt });
      if (!cancelled) setHangar(result);
    });
    return () => {
      cancelled = true;
      setHangar(null);
    };
  }, [scene]);

  // Nothing under the ground is drawn (see `LOWEST_DRAWN`): the hall, its outside and what
  // stands round it all go through the renderer's own clipping plane.
  useEffect(() => {
    gl.clippingPlanes = [new Plane(new Vector3(0, 1, 0), -LOWEST_DRAWN)];
    return () => {
      gl.clippingPlanes = [];
    };
  }, [gl]);

  // The apron's scenery joins the hall once both are there.
  const [outside, setOutside] = useState<BuiltApron | null>(null);
  useEffect(() => {
    if (!hangar || !apron) return;
    let cancelled = false;
    let built: BuiltApron | null = null;
    const askedAt = performance.now();
    void keptApron(apron, hangar).then((result) => {
      entryTimeline.mark('apronBuilt', { tookMs: performance.now() - askedAt });
      if (cancelled) return;
      built = result;
      hangar.object.add(result.object);
      hangar.setOutdoorTextures(result);
      setOutside(result);
    });
    return () => {
      cancelled = true;
      if (built) {
        // Kept for the session with its hangar (see `keptApron`): taken out, not freed.
        hangar.setOutdoorTextures(null);
        hangar.object.remove(built.object);
      }
      setOutside(null);
    };
  }, [hangar, apron]);

  // Out on the ramp: the ground equipment round the aircraft (see `planRampEquipment`), in the
  // apron scenery's frame, which starts at the door.
  const rampShape = ramp?.shape ?? null;
  const placements = useMemo(
    () =>
      hangar && rampShape ? planRampEquipment(shapeMoved(rampShape, hangar.size.depth / 2)) : null,
    [hangar, rampShape]
  );
  const { data: equipmentModel } = useRampEquipment(placements);
  const [equipment, setEquipment] = useState<BuiltApron | null>(null);
  const onRamp = rampZ !== null;
  useEffect(() => {
    if (!hangar || !equipmentModel || !onRamp) return;
    let cancelled = false;
    let built: BuiltApron | null = null;
    void buildApron(
      equipmentModel,
      MOST_ANISOTROPY,
      -hangar.size.depth / 2,
      hangar.size,
      hangar.falling,
      hangar.floods
    ).then((result) => {
      if (cancelled) {
        result.dispose();
        return;
      }
      built = result;
      hangar.object.add(result.object);
      setEquipment(result);
    });
    return () => {
      cancelled = true;
      if (built) {
        hangar.object.remove(built.object);
        built.dispose();
      }
      setEquipment(null);
    };
  }, [hangar, equipmentModel, onRamp]);

  // Out on the ramp, whatever stands where the aircraft is parked is set aside.
  const rampLength = ramp?.length ?? 0;
  const rampSpan = ramp?.span ?? 0;
  useEffect(() => {
    if (!hangar || !outside) return;
    outside.keepClear(
      rampZ === null ? null : rampClearGround(-hangar.size.depth / 2, rampZ, rampLength, rampSpan)
    );
    onChanged?.();
    invalidate();
  }, [hangar, outside, rampZ, rampLength, rampSpan, onChanged, invalidate]);
  useEffect(() => {
    hangar?.setShell(shellShown);
    onChanged?.();
    invalidate();
  }, [hangar, shellShown, onChanged, invalidate]);
  useEffect(() => {
    if (!hangar || !onStanding) return;
    onStanding({
      obstacles: outside ? [...hangar.standing, outside.object] : hangar.standing,
      doorway: hangar.doorway,
    });
    return () => onStanding(null);
  }, [hangar, outside, onStanding]);

  // Mirror reflections are aimed at this hall's walls, and the lamp sampler is handed out.
  useEffect(() => {
    if (!hangar) return;
    const { width, depth, height } = hangar.size;
    // Out on the ramp what the aircraft mirrors is far off: the sky, the apron, the hangar.
    if (rampZ === null) {
      setReflectionRoom(
        new Vector3(-width / 2, 0, -depth / 2),
        new Vector3(width / 2, height, depth / 2),
        new Vector3(0, captureHeight, 0)
      );
    } else {
      clearReflectionRoom();
    }
    if (lampSampler) lampSampler.current = hangar.sampleLamps;
    return () => {
      clearReflectionRoom();
      if (lampSampler) lampSampler.current = null;
    };
  }, [hangar, captureHeight, lampSampler, rampZ]);

  // The light is measured through the hall, and out over the ramp when the aircraft stands there.
  const lightBox: LightBox | null = useMemo(
    () =>
      hangar
        ? rampZ === null
          ? hangar.size
          : rampLightBox(hangar.size, rampZ, rampLength, rampSpan)
        : null,
    [hangar, rampZ, rampLength, rampSpan]
  );
  useEffect(() => {
    if (lightBox) hangar?.setStand(lightBox);
  }, [hangar, lightBox]);
  const hallLight = useMemo(
    () =>
      lightBox ? createHallLight(lightBox, rampZ === null ? undefined : RAMP_PROBES_ALONG) : null,
    [lightBox, rampZ]
  );
  useEffect(() => () => hallLight?.dispose(), [hallLight]);
  const lit = useRef(false);
  const metered = useRef(-Infinity);
  useEffect(() => {
    lit.current = false;
  }, [hallLight]);

  const capture = useMemo(() => {
    const target = new WebGLCubeRenderTarget(REFLECTION_PX, { type: HalfFloatType });
    return { target, camera: new CubeCamera(0.5, 1000, target), filter: new PMREMGenerator(gl) };
  }, [gl]);
  // A tiny view of the whole hall, read back for the colour of its haze.
  const meter = useMemo(() => {
    const target = new WebGLCubeRenderTarget(METER_PX, { type: HalfFloatType });
    return {
      target,
      camera: new CubeCamera(0.5, 1000, target),
      // Read back as one strip of its six faces: one fetch from the graphics card, not six.
      strip: createCubeStrip(METER_PX),
      /** Counts the readings asked for, so one that comes back late is not put over a newer one. */
      asked: 0,
      gone: false,
    };
  }, []);
  // The hall's air is the weather's: as clear, or as thick, as the air outside its door.
  const haze = useMemo(() => createAir(), []);
  useEffect(() => {
    world.fog = haze;
    return () => {
      world.fog = null;
      setWhiteBalance(null);
      meter.gone = true;
      meter.target.dispose();
      meter.strip.dispose();
    };
  }, [world, haze, meter]);
  const reflections = useRef<WebGLRenderTarget | null>(null);
  useEffect(
    () => () => {
      world.environment = null;
      reflections.current?.dispose();
      reflections.current = null;
      capture.target.dispose();
      capture.filter.dispose();
    },
    [capture, world]
  );

  useEffect(() => {
    hangar?.setLampShadows(lampShadows);
    onChanged?.();
    invalidate();
  }, [hangar, lampShadows, onChanged, invalidate]);

  const door = useRef(doorOpen ? 1 : 0);
  const stale = useRef(true);
  const frame = useRef(0);
  const markStale = useCallback(() => {
    stale.current = true;
    if (lightChanged) lightChanged.current = true;
    invalidate();
  }, [invalidate, lightChanged]);
  useEffect(markStale, [
    hangar,
    aircraft,
    aircraftBeams,
    captureHeight,
    doorOpen,
    floorReflection,
    lightBox,
    markStale,
  ]);
  // The lamps switched: the hall's light changed, so the reflections and the meter with it.
  useEffect(() => {
    hangar?.setLamps(lampsOn);
    markStale();
  }, [hangar, lampsOn, markStale]);
  // A new hour or new weather outside: the reflections and the light meter are taken again.
  useEffect(() => {
    hangar?.setSky(sky, wet);
    outside?.setSky(sky, wet);
    equipment?.setSky(sky, wet);
    setAir(haze, sky.extinction);
    markStale();
  }, [hangar, outside, equipment, haze, sky, wet, markStale]);

  useEffect(() => {
    hangar?.setAir(air);
    invalidate();
  }, [hangar, air, invalidate]);
  const outsideClock = useRef(0);
  // A beacon that turns and lamps that flash need frames of their own while they are lit and
  // the camera is out among them; the view is otherwise drawn only when something changes.
  const lampsMove = Boolean(outside?.moves) && shellShown && outdoorLampsOn(sky.dark) > 0;
  useEffect(() => {
    if (!lampsMove || held) return;
    const timer = setInterval(() => {
      onChanged?.();
      invalidate();
    }, MOVING_LAMP_FRAME_MS);
    return () => clearInterval(timer);
  }, [lampsMove, held, onChanged, invalidate]);

  useFrame((_, deltaS) => {
    if (!hangar) return;
    // The outdoors moves on only with frames drawn while the view is live, and never by more
    // than a tenth of a second, so nothing jumps after a pause.
    if (!frozen?.current) {
      outsideClock.current += Math.min(deltaS, MOST_OUTSIDE_STEP_S);
      hangar.setTime(outsideClock.current);
      outside?.setTime(outsideClock.current);
      equipment?.setTime(outsideClock.current);
    }
    // A view of the hall from anywhere but the camera is taken without the floor's mirror,
    // which is drawn for the camera's eye alone.
    const takeReflections = () => {
      const showAircraft = hideSurfaces([aircraft ?? null]);
      floorMirrorShown.value = 0;
      capture.camera.position.set(0, captureHeight, standZ);
      capture.camera.update(gl, world);
      floorMirrorShown.value = 1;
      showAircraft();
      const previous = reflections.current;
      reflections.current = capture.filter.fromCubemap(capture.target.texture);
      world.environment = reflections.current.texture;
      previous?.dispose();
    };
    // The probes look at the hall without the aircraft, which would shut in the ones that stand
    // inside it, and without the lamps' faces, whose light the lamps themselves already give.
    const lookRound = (probes: number) => {
      if (!hallLight) return;
      floorMirrorShown.value = 0;
      hallLight.look(gl, world, probes, [aircraft ?? null, hangar.lampFaces]);
      floorMirrorShown.value = 1;
    };
    // The dust in the hall's air is lit by the light all round it: the haze takes the hall's
    // average colour. The lamps' own faces are left out: the dust is lit by what they light.
    // Waited for only the first time, when nothing may be shown before it is known. After that
    // the reading is fetched without holding the window up, and used when it comes back.
    const meterLight = (waitedFor: boolean) => {
      const showAgain = hideSurfaces([aircraft ?? null, hangar.lampFaces]);
      meter.camera.position.set(0, captureHeight, standZ);
      meter.camera.update(gl, world);
      showAgain();
      const drawing = gl.getRenderTarget();
      meter.strip.draw(gl, meter.target.texture);
      gl.setRenderTarget(drawing);
      const settle = () => {
        const mean = meanRadiance(meter.strip.pixels);
        haze.color.setRGB(...mean);
        // The same light is what the camera takes for white: the light all round the aircraft.
        setWhiteBalance(mean);
      };
      const asked = ++meter.asked;
      const area = [meter.strip.target, 0, 0, 6 * METER_PX, METER_PX, meter.strip.pixels] as const;
      if (waitedFor) {
        gl.readRenderTargetPixels(...area);
        settle();
        return;
      }
      void gl
        .readRenderTargetPixelsAsync(...area)
        .then(() => {
          if (meter.gone || asked !== meter.asked) return;
          settle();
          onChanged?.();
          invalidate();
        })
        .catch(() => undefined);
    };

    const goal = doorOpen ? 1 : 0;
    if (settledRef) {
      settledRef.current =
        door.current === goal && !stale.current && !(hallLight && hallLight.pending() > 0);
    }
    // The hall is lit in full before its door moves: with the door open every probe looks out
    // at the apron and the sky too, and the same first look took a second instead of a fifth.
    if (door.current !== goal && (lit.current || !hallLight)) {
      const step = deltaS / DOOR_TRAVEL_S;
      door.current =
        goal > door.current
          ? Math.min(goal, door.current + step)
          : Math.max(goal, door.current - step);
      hangar.setDoor(easeInOut(door.current));
      hallLight?.refresh();
      lookRound(PROBES_A_FRAME);
      if (frame.current++ % REFLECTION_EVERY === 0) {
        takeReflections();
        // Fetched from the graphics card, which holds the window up until the card has caught
        // up: a few times a second is as often as the haze's colour needs it.
        const now = performance.now();
        if (now - metered.current >= METER_EVERY_MS) {
          metered.current = now;
          meterLight(false);
        }
        if (lightChanged) lightChanged.current = true;
      }
      stale.current = true;
    } else if (stale.current || (!lit.current && hallLight)) {
      const lightingFrom = performance.now();
      const firstLight = !lit.current;
      hangar.setDoor(easeInOut(door.current));
      // Read here, once the aircraft stands where it will.
      hangar.setAircraftBeams(aircraftBeams ?? []);
      hallLight?.refresh();
      // The first time, every probe looks at once, twice over: the hall is never shown unlit.
      if (hallLight && !lit.current) {
        lookRound(2 * hallLight.probes);
        lit.current = true;
      }
      takeReflections();
      meterLight(firstLight);
      // After the captures, which hide the aircraft: its shadow is drawn with it in place.
      hangar.refreshLampShadows();
      stale.current = door.current !== goal;
      if (firstLight) entryTimeline.mark('hallLit', { tookMs: performance.now() - lightingFrom });
      if (lightChanged) lightChanged.current = true;
    } else if (hallLight && hallLight.pending() > 0 && aircraft) {
      // Not while the aircraft is still on its way: its arrival lights the hall again from the
      // start, so settling the light before it would be done twice over, and it takes the
      // graphics card from the aircraft being put together.
      // The light settles over the next frames; the reflections and the haze follow it once
      // it has.
      lookRound(PROBES_A_FRAME);
      if (hallLight.pending() === 0) {
        takeReflections();
        meterLight(false);
        entryTimeline.mark('lightSettled');
      }
      if (lightChanged) lightChanged.current = true;
    } else {
      return;
    }
    onChanged?.();
    invalidate();
  });

  // The apron's own shader takes no shadow map: on the ramp the aircraft's shadow lies over it,
  // as dark as the sun's share of the light there.
  const rampShadow = shadowDepth(
    luma([sky.sun.r, sky.sun.g, sky.sun.b]),
    sky.sunDirection[1],
    luma([sky.ambient.r, sky.ambient.g, sky.ambient.b])
  );
  const rampShadowSide = Math.max(rampLength, rampSpan) * 3;

  return (
    <>
      <color attach={SCENE_BACKGROUND} args={[HANGAR_SKY]} />
      {rampZ !== null && rampShadow > 0 && (
        <mesh
          rotation-x={-Math.PI / 2}
          position={[0, RAMP_SHADOW_LIFT, rampZ]}
          receiveShadow
          renderOrder={1}
        >
          <planeGeometry args={[rampShadowSide, rampShadowSide]} />
          <shadowMaterial transparent opacity={rampShadow} depthWrite={false} />
        </mesh>
      )}
      {hangar && (
        <>
          <primitive object={hangar.object} />
          <Suspense fallback={null}>
            <ConcreteFloor
              width={hangar.size.width}
              depth={hangar.size.depth}
              reflective={floorReflection}
              unmirrored={hangar.lampFaces}
              onReady={markStale}
            />
          </Suspense>
        </>
      )}
    </>
  );
});
