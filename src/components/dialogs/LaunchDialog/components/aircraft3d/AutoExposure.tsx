import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { BloomEffect } from 'postprocessing';
import {
  Color,
  HalfFloatType,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  ShaderMaterial,
  type Texture,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Degrees, Meters, Milliseconds } from '@/types/units';
import { hideSurfacesExcept } from './hallLight';
import {
  adapt,
  createGreyCard,
  distanceToSeeWhole,
  drawnLuminances,
  meanOf,
  pixelLuminances,
  settledExposure,
} from './metering';

/** The meter's views of one reading: the picture, the picture without its subject, the lens's glare. */
const BANDS = 2;
/** Draws the glare pass's picture, at the strength the view adds it with, into the meter's own. */
function createGlareCopy(): {
  draw: (renderer: WebGLRenderer, lens: BloomEffect | null) => void;
  dispose: () => void;
} {
  const map = { value: null as Texture | null };
  const strength = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { map, strength },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4( position.xy, 0.0, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float strength;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4( strength > 0.0 ? texture2D( map, vUv ).rgb * strength : vec3( 0.0 ), 1.0 );
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new FullScreenQuad(material);
  return {
    draw: (renderer, lens) => {
      // No glare has been drawn before the first frame: nothing is added then.
      map.value = lens?.texture ?? null;
      strength.value = lens?.texture ? lens.intensity : 0;
      quad.render(renderer);
    },
    dispose: () => {
      material.dispose();
      quad.dispose();
    },
  };
}
/** Height of the meter's small view of the picture, in pixels; its width follows the canvas. */
const METER_PX = 128;
/** The lens the meter looks at the whole subject through. */
const METER_FIELD_OF_VIEW: Degrees = 30;
/**
 * A reading costs a small view of the scene and a fetch from the graphics card, which holds the
 * window up until the card has caught up: at most one this often. The exposure still moves on
 * every frame, towards the last reading.
 */
const METER_EVERY_MS: Milliseconds = 200;
/** The camera is metered again once it has moved this share of its distance from the aircraft. */
const MOVED_SHARE = 0.25;
/** Or once it has turned this far, in radians. */
const TURNED_RAD = 0.15;
/** Below this the camera has not moved. */
const AT_REST_M = 0.01;
const AT_REST_RAD = 0.001;

/** The ball a subject fits in, and the point the camera turns about. */
interface SubjectBall {
  centre: Vector3;
  radius: Meters;
  turnsAbout: Vector3;
}

/**
 * Stands the meter's camera where it sees the whole of the subject, on the side of it that
 * `camera` is on. `towards` is scratch space.
 */
function lookAtWhole(
  meter: PerspectiveCamera,
  camera: PerspectiveCamera,
  around: SubjectBall,
  aspect: number,
  towards: Vector3
): void {
  const distance = distanceToSeeWhole(around.radius, METER_FIELD_OF_VIEW, aspect);
  towards.copy(camera.position).sub(around.turnsAbout);
  if (towards.lengthSq() === 0) towards.set(0, 0, 1);
  meter.position.copy(around.centre).addScaledVector(towards.normalize(), distance);
  meter.lookAt(around.centre);
  meter.aspect = aspect;
  meter.near = Math.max(0.05, distance - around.radius);
  meter.far = distance + around.radius;
  meter.layers.mask = camera.layers.mask;
  meter.updateProjectionMatrix();
  meter.updateMatrixWorld();
}

interface AutoExposureProps {
  /** Set when the light changed (a door, a lamp, the hour): the scene is metered again. */
  dueRef: RefObject<boolean>;
  /** What the picture is of: the meter reads the light falling on it. */
  subject: Object3D | null;
  /**
   * The ball the subject fits in, its middle and its radius, and the point the camera turns
   * about: the side the subject is metered from is the camera's side of that point, which stays
   * the same as the camera comes closer.
   */
  around: SubjectBall;
  /**
   * The view's glare pass: what the lens scatters over the picture reaches the sensor too, so the
   * meter reads its last picture along with the scene (see `meteredLuminance`).
   */
  glare: RefObject<BloomEffect | null>;
  /**
   * Called on every frame the exposure changes or asks for, before the frame is drawn. The
   * exposure changes nothing in the scene, so the view need not gather its still picture again
   * for it (see `exposed` in the view). Runs before the view's own frame work, as a child's
   * frame callback is subscribed before its parent's.
   */
  onChanged?: () => void;
  /**
   * True while a film is shot (see `cinematicTour`): the exposure is held, as a film camera's
   * stop is for a lit set, and read again only when `snapRef` asks.
   */
  holdRef?: RefObject<boolean>;
  /**
   * Set to have the next reading waited for and taken at once, without adapting: for a cut while
   * the picture is black. Cleared once it is taken.
   */
  snapRef?: RefObject<boolean>;
  /**
   * What the metered exposure is multiplied by: 1 exposes a grey card to middle grey, less
   * holds white paint off white so its shine reads. Read at each metering.
   */
  biasRef?: RefObject<number>;
}

/**
 * The camera's automatic exposure, metered as a photographer does with a grey card and not off
 * the picture: it reads the light falling on the aircraft, all of it, seen from the side the
 * camera is on, adds what the lens's own glare lays over the picture, and brings a grey card in
 * that light to middle grey (see `settledExposure`), adapting over a moment as an eye does.
 * Reading the light and not the surfaces keeps each as bright as it is: a white airliner comes
 * out white and a dark one dark. Reading the whole aircraft and not the frame keeps the exposure
 * where it is when the camera only comes closer. Every light in the scene is in its real figure
 * (see `photometry`), so this is the one place the picture's brightness is set.
 */
export function AutoExposure({
  dueRef,
  subject,
  around,
  glare,
  onChanged,
  holdRef,
  snapRef,
  biasRef,
}: AutoExposureProps) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const meter = useMemo(() => {
    const target = new WebGLRenderTarget(METER_PX, BANDS * METER_PX, { type: HalfFloatType });
    target.scissorTest = true;
    return target;
  }, []);
  const pixels = useRef(new Uint16Array(0));
  /** A reading asked of the graphics card and not yet back. */
  const reading = useRef(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const glareCopy = useMemo(() => createGlareCopy(), []);
  const card = useMemo(() => createGreyCard(), []);
  const meterCamera = useMemo(() => new PerspectiveCamera(METER_FIELD_OF_VIEW), []);
  const cleared = useMemo(() => new Color(), []);
  const towards = useMemo(() => new Vector3(), []);
  useEffect(
    () => () => {
      card.dispose();
      meter.dispose();
      glareCopy.dispose();
      gl.toneMappingExposure = 1;
    },
    [card, meter, glareCopy, gl]
  );
  const goal = useRef<number | null>(null);
  const lastReading = useRef({
    frame: -Infinity,
    at: new Vector3(Infinity, Infinity, Infinity),
    facing: new Quaternion(),
    fov: 0,
  });
  const before = useMemo(
    () => ({ at: new Vector3(Infinity, Infinity, Infinity), facing: new Quaternion() }),
    []
  );

  useFrame((state, deltaS) => {
    const { gl: renderer, scene, size } = state;
    const camera = state.camera as PerspectiveCamera;
    const frame = performance.now();
    const at = camera.position;
    const atRest =
      at.distanceTo(before.at) < AT_REST_M &&
      camera.quaternion.angleTo(before.facing) < AT_REST_RAD;
    before.at.copy(at);
    before.facing.copy(camera.quaternion);
    const last = lastReading.current;
    const moved = at.distanceTo(last.at);
    const turned = camera.quaternion.angleTo(last.facing);
    const changed = moved > AT_REST_M || turned > AT_REST_RAD || camera.fov !== last.fov;
    const held = holdRef?.current === true;
    const snap = snapRef?.current === true;
    const wanted = held
      ? snap
      : snap ||
        dueRef.current ||
        moved > MOVED_SHARE * Math.max(1, at.length()) ||
        turned > TURNED_RAD ||
        (atRest && changed);
    if (wanted && (reading.current || frame - last.frame < METER_EVERY_MS)) {
      onChanged?.();
      invalidate();
    } else if (wanted) {
      const width = Math.max(1, Math.round((METER_PX * size.width) / Math.max(1, size.height)));
      // The views go into one picture, one above the other, and come back in one fetch: each
      // fetch from the graphics card holds the window up for about as long whatever its size.
      if (meter.width !== width) meter.setSize(width, BANDS * METER_PX);
      const count = width * METER_PX * 4;
      if (pixels.current.length !== BANDS * count) {
        pixels.current = new Uint16Array(BANDS * count);
      }
      const band = (index: number) => {
        const y = index * METER_PX;
        meter.viewport.set(0, y, width, METER_PX);
        meter.scissor.set(0, y, width, METER_PX);
        renderer.setRenderTarget(meter);
      };
      // The first reading is waited for, so no frame is shown before the exposure is set. Every
      // later one is fetched without holding the window up: waiting on the graphics card for
      // each was most of what made the view stutter while the hall's light settled.
      const first = goal.current === null || snap;
      const both = pixels.current;
      const onCard = both.subarray(0, count);
      const scattered = both.subarray(count);
      const settle = () => {
        const lit = drawnLuminances(onCard);
        if (lit.length > 0) {
          goal.current =
            settledExposure(lit, meanOf(pixelLuminances([scattered]))) * (biasRef?.current ?? 1);
        }
      };
      // The whole subject, alone, from the side the camera is on: nothing stands in the way,
      // and how much of it the picture itself shows makes no difference.
      let eye = camera;
      let showAgain = () => {};
      if (subject) {
        lookAtWhole(meterCamera, camera, around, width / METER_PX, towards);
        showAgain = hideSurfacesExcept(scene, subject);
        eye = meterCamera;
      }
      const drawing = renderer.getRenderTarget();
      const clearedTo = renderer.getClearAlpha();
      renderer.getClearColor(cleared);
      // Its shadows stay where they are: no shadow map is drawn again for this.
      const shadowsFollowed = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      const background = scene.background;
      const overridden = scene.overrideMaterial;
      // A grey card for every surface shows the light on each; nothing is painted behind.
      scene.overrideMaterial = card;
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      band(0);
      renderer.clear();
      renderer.render(scene, eye);
      renderer.setClearColor(cleared, clearedTo);
      scene.background = background;
      scene.overrideMaterial = overridden;
      renderer.shadowMap.autoUpdate = shadowsFollowed;
      showAgain();
      // The glare of the last frame drawn: none before the first, so that one is metered again.
      band(1);
      glareCopy.draw(renderer, glare.current);
      const area = [meter, 0, 0, width, BANDS * METER_PX, both] as const;
      const fetched = first
        ? (renderer.readRenderTargetPixels(...area), null)
        : renderer.readRenderTargetPixelsAsync(...area);
      renderer.setRenderTarget(drawing);
      if (first) {
        settle();
        if (goal.current !== null) renderer.toneMappingExposure = goal.current;
        if (snapRef) snapRef.current = false;
      } else {
        reading.current = true;
        void fetched
          ?.then(() => {
            if (!gone.current) settle();
          })
          .catch(() => undefined)
          .finally(() => {
            reading.current = false;
            if (gone.current) return;
            onChanged?.();
            invalidate();
          });
      }
      dueRef.current = first;
      lastReading.current = {
        frame,
        at: at.clone(),
        facing: camera.quaternion.clone(),
        fov: camera.fov,
      };
    }
    if (goal.current === null || renderer.toneMappingExposure === goal.current) return;
    renderer.toneMappingExposure = adapt(renderer.toneMappingExposure, goal.current, deltaS);
    onChanged?.();
    // This frame is drawn at the new exposure: another is asked for only while it has further
    // to go, since a frame asked for and left over would read to the view as a change in the
    // scene and start its still picture again.
    if (renderer.toneMappingExposure !== goal.current) invalidate();
  });
  return null;
}
