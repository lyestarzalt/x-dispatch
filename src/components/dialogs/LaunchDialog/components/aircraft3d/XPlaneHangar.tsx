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
  FogExp2,
  HalfFloatType,
  type Object3D,
  PMREMGenerator,
  Vector3,
  WebGLCubeRenderTarget,
  type WebGLRenderTarget,
} from 'three';
import type { AircraftModel, HangarScene } from '@/types/aircraftModel';
import type { Meters, Seconds } from '@/types/units';
import { ConcreteFloor } from './ConcreteFloor';
import { type BuiltApron, buildApron } from './apronScenery';
import { type BuiltHangar, HANGAR_SKY, buildHangar } from './buildHangar';
import { type Radiance, adapt, exposureFor, meanRadiance } from './metering';
import { type OutsideAir, STILL_AIR } from './outdoors';
import { clearReflectionRoom, setReflectionRoom } from './roomReflections';
import type { SkyLook } from './skyLook';

/** The most the outdoors moves on between two frames. */
const MOST_OUTSIDE_STEP_S: Seconds = 0.1;
/** How long the door takes to run from shut to open. */
const DOOR_TRAVEL_S: Seconds = 3;
/** Side of each face of the reflection capture, in pixels. */
const REFLECTION_PX = 256;
/** While the door moves, the reflections are taken again every this many frames. */
const REFLECTION_EVERY = 6;
const SCENE_BACKGROUND = 'background';
/** Side of each face of the light meter's view of the hall, in pixels. */
const METER_PX = 8;
const CUBE_FACES = [0, 1, 2, 3, 4, 5];
/** Dust in the air of a big hall: the far wall is a tenth veiled, the aircraft hardly at all. */
const HAZE_DENSITY = 0.0055;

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
  /** The lamps shadow the aircraft itself (see `BuiltHangar.setLampShadows`). */
  lampShadows?: boolean;
  /** What stands outside on the apron (see `buildApron`); it arrives after the hall. */
  apron?: AircraftModel | null;
  /** The sun may shine in through the door (see `BuiltHangar.letSunIn`). */
  sunShadows?: boolean;
  /** The floor mirrors the aircraft (see `ConcreteFloor`). */
  floorReflection?: boolean;
  /** Called on every frame in which the hall's light or door changed. */
  onChanged?: () => void;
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
  sunShadows = false,
  apron,
  floorReflection = false,
  sky,
  wet = false,
  air = STILL_AIR,
  frozen,
  onChanged,
}: XPlaneHangarProps) {
  const gl = useThree((state) => state.gl);
  const world = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const [hangar, setHangar] = useState<BuiltHangar | null>(null);

  useEffect(() => {
    let cancelled = false;
    let built: BuiltHangar | null = null;
    void buildHangar(scene, gl.capabilities.getMaxAnisotropy()).then((result) => {
      if (cancelled) {
        result.dispose();
        return;
      }
      built = result;
      setHangar(result);
    });
    return () => {
      cancelled = true;
      built?.dispose();
      setHangar(null);
    };
  }, [scene, gl]);

  // The apron's scenery joins the hall once both are there.
  const [outside, setOutside] = useState<BuiltApron | null>(null);
  useEffect(() => {
    if (!hangar || !apron) return;
    let cancelled = false;
    let built: BuiltApron | null = null;
    void buildApron(
      apron,
      gl.capabilities.getMaxAnisotropy(),
      -hangar.size.depth / 2,
      hangar.size,
      hangar.falling
    ).then((result) => {
      if (cancelled) {
        result.dispose();
        return;
      }
      built = result;
      hangar.object.add(result.object);
      setOutside(result);
    });
    return () => {
      cancelled = true;
      if (built) {
        hangar.object.remove(built.object);
        built.dispose();
      }
      setOutside(null);
    };
  }, [hangar, apron, gl]);

  // Mirror reflections are aimed at this hall's walls, and the lamp sampler is handed out.
  useEffect(() => {
    if (!hangar) return;
    const { width, depth, height } = hangar.size;
    setReflectionRoom(
      new Vector3(-width / 2, 0, -depth / 2),
      new Vector3(width / 2, height, depth / 2),
      new Vector3(0, captureHeight, 0)
    );
    if (lampSampler) lampSampler.current = hangar.sampleLamps;
    return () => {
      clearReflectionRoom();
      if (lampSampler) lampSampler.current = null;
    };
  }, [hangar, captureHeight, lampSampler]);

  const capture = useMemo(() => {
    const target = new WebGLCubeRenderTarget(REFLECTION_PX, { type: HalfFloatType });
    return { target, camera: new CubeCamera(0.5, 1000, target), filter: new PMREMGenerator(gl) };
  }, [gl]);
  // The light meter: a tiny view of the whole hall, read back to set the exposure and the haze.
  const meter = useMemo(() => {
    const target = new WebGLCubeRenderTarget(METER_PX, { type: HalfFloatType });
    return {
      target,
      camera: new CubeCamera(0.5, 1000, target),
      pixels: new Uint16Array(METER_PX * METER_PX * 4),
    };
  }, []);
  const haze = useMemo(() => new FogExp2(0x000000, HAZE_DENSITY), []);
  const exposure = useRef<number | null>(null);
  useEffect(() => {
    world.fog = haze;
    return () => {
      world.fog = null;
      gl.toneMappingExposure = 1;
      meter.target.dispose();
    };
  }, [world, gl, haze, meter]);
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
    hangar?.letSunIn(sunShadows);
    onChanged?.();
    invalidate();
  }, [hangar, lampShadows, sunShadows, onChanged, invalidate]);

  const door = useRef(doorOpen ? 1 : 0);
  const stale = useRef(true);
  const frame = useRef(0);
  const markStale = useCallback(() => {
    stale.current = true;
    invalidate();
  }, [invalidate]);
  useEffect(markStale, [hangar, aircraft, captureHeight, doorOpen, floorReflection, markStale]);
  // The lamps switched: the hall's light changed, so the reflections and the meter with it.
  useEffect(() => {
    hangar?.setLamps(lampsOn);
    markStale();
  }, [hangar, lampsOn, markStale]);
  // A new hour or new weather outside: the reflections and the light meter are taken again.
  useEffect(() => {
    hangar?.setSky(sky, wet);
    outside?.setSky(sky, wet);
    markStale();
  }, [hangar, outside, sky, wet, markStale]);

  useEffect(() => {
    hangar?.setAir(air);
    invalidate();
  }, [hangar, air, invalidate]);
  const outsideClock = useRef(0);

  useFrame((_, deltaS) => {
    if (!hangar) return;
    // The outdoors moves on only with frames drawn while the view is live, and never by more
    // than a tenth of a second, so nothing jumps after a pause.
    if (!frozen?.current) {
      outsideClock.current += Math.min(deltaS, MOST_OUTSIDE_STEP_S);
      hangar.setTime(outsideClock.current);
    }
    const takeReflections = () => {
      if (aircraft) aircraft.visible = false;
      capture.camera.position.set(0, captureHeight, 0);
      capture.camera.update(gl, world);
      if (aircraft) aircraft.visible = true;
      const previous = reflections.current;
      reflections.current = capture.filter.fromCubemap(capture.target.texture);
      world.environment = reflections.current.texture;
      previous?.dispose();
    };
    // Measures the light in the hall, as a camera's meter would: the haze takes its colour and
    // the exposure its goal. The lamps' own faces are left out, since they would swamp it.
    const meterLight = () => {
      if (aircraft) aircraft.visible = false;
      hangar.lampFaces.visible = false;
      meter.camera.position.set(0, captureHeight, 0);
      meter.camera.update(gl, world);
      hangar.lampFaces.visible = true;
      if (aircraft) aircraft.visible = true;
      const sum: Radiance = [0, 0, 0];
      for (const face of CUBE_FACES) {
        gl.readRenderTargetPixels(meter.target, 0, 0, METER_PX, METER_PX, meter.pixels, face);
        meanRadiance(meter.pixels).forEach((value, channel) => (sum[channel]! += value / 6));
      }
      haze.color.setRGB(...sum);
      const goal = exposureFor(sum);
      // The first reading sets the exposure outright; later ones are adapted to.
      if (exposure.current === null) gl.toneMappingExposure = goal;
      exposure.current = goal;
    };

    const goal = doorOpen ? 1 : 0;
    if (door.current !== goal) {
      const step = deltaS / DOOR_TRAVEL_S;
      door.current =
        goal > door.current
          ? Math.min(goal, door.current + step)
          : Math.max(goal, door.current - step);
      hangar.setDoor(easeInOut(door.current));
      if (frame.current++ % REFLECTION_EVERY === 0) {
        takeReflections();
        meterLight();
      }
      stale.current = true;
    } else if (stale.current) {
      hangar.setDoor(easeInOut(door.current));
      takeReflections();
      takeReflections();
      meterLight();
      // After the captures, which hide the aircraft: its shadow is drawn with it in place.
      hangar.refreshLampShadows();
      stale.current = false;
    } else if (exposure.current === null || gl.toneMappingExposure === exposure.current) {
      return;
    }
    if (exposure.current !== null) {
      gl.toneMappingExposure = adapt(gl.toneMappingExposure, exposure.current, deltaS);
    }
    onChanged?.();
    invalidate();
  });

  return (
    <>
      <color attach={SCENE_BACKGROUND} args={[HANGAR_SKY]} />
      {hangar && (
        <>
          <primitive object={hangar.object} />
          <Suspense fallback={null}>
            <ConcreteFloor
              width={hangar.size.width}
              depth={hangar.size.depth}
              reflective={floorReflection}
              sunShadow={sunShadows}
              onReady={markStale}
            />
          </Suspense>
        </>
      )}
    </>
  );
});
