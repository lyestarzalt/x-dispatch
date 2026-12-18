import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  Color,
  HalfFloatType,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { Degrees, Meters } from '@/types/units';
import { hideSurfacesExcept } from './hallLight';
import {
  adapt,
  createGreyCard,
  distanceToSeeWhole,
  drawnLuminances,
  settledExposure,
} from './metering';

/** Height of the meter's small view of the picture, in pixels; its width follows the canvas. */
const METER_PX = 128;
/** The lens the meter looks at the whole subject through. */
const METER_FIELD_OF_VIEW: Degrees = 30;
/** A reading costs one small view of the scene: at most one every this many frames. */
const METER_EVERY = 6;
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
  /** Called on every frame in which the exposure changed. */
  onChanged?: () => void;
}

/**
 * The camera's exposure, set as a photographer sets it with a grey card held at the subject:
 * it meters the light falling on the aircraft, all of it, seen from the side the camera is on,
 * and brings a grey card in that light to middle grey (see `settledExposure`), adapting over a
 * moment as an eye does. Reading the light and not the surfaces keeps each as bright as it is: a
 * white airliner comes out white and a dark one dark, and the floor the same grey under either.
 * Reading the whole aircraft and not the frame keeps the exposure where it is when the camera
 * only comes closer. Every light in the scene is in its real figure (see `photometry`), so this
 * is the one place the picture's brightness is set.
 */
export function AutoExposure({ dueRef, subject, around, onChanged }: AutoExposureProps) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const meter = useMemo(
    () => new WebGLRenderTarget(METER_PX, METER_PX, { type: HalfFloatType }),
    []
  );
  const pixels = useRef(new Uint16Array(0));
  const card = useMemo(() => createGreyCard(), []);
  const meterCamera = useMemo(() => new PerspectiveCamera(METER_FIELD_OF_VIEW), []);
  const cleared = useMemo(() => new Color(), []);
  const towards = useMemo(() => new Vector3(), []);
  useEffect(
    () => () => {
      card.dispose();
      meter.dispose();
      gl.toneMappingExposure = 1;
    },
    [card, meter, gl]
  );
  const goal = useRef<number | null>(null);
  const frames = useRef(0);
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
    frames.current += 1;
    const frame = frames.current;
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
    const wanted =
      dueRef.current ||
      moved > MOVED_SHARE * Math.max(1, at.length()) ||
      turned > TURNED_RAD ||
      (atRest && changed);
    if (wanted && frame - last.frame < METER_EVERY) {
      invalidate();
    } else if (wanted) {
      const width = Math.max(1, Math.round((METER_PX * size.width) / Math.max(1, size.height)));
      if (meter.width !== width) meter.setSize(width, METER_PX);
      if (pixels.current.length !== width * METER_PX * 4) {
        pixels.current = new Uint16Array(width * METER_PX * 4);
      }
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
      const overridden = scene.overrideMaterial;
      const background = scene.background;
      renderer.shadowMap.autoUpdate = false;
      // A grey card for every surface shows the light on each; nothing is painted behind.
      scene.overrideMaterial = card;
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(meter);
      renderer.clear();
      renderer.render(scene, eye);
      renderer.readRenderTargetPixels(meter, 0, 0, width, METER_PX, pixels.current);
      renderer.setRenderTarget(drawing);
      renderer.setClearColor(cleared, clearedTo);
      scene.background = background;
      scene.overrideMaterial = overridden;
      renderer.shadowMap.autoUpdate = shadowsFollowed;
      showAgain();
      const lit = drawnLuminances(pixels.current);
      const first = goal.current === null;
      if (lit.length > 0) goal.current = settledExposure(lit);
      if (first && goal.current !== null) renderer.toneMappingExposure = goal.current;
      dueRef.current = false;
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
    invalidate();
  });
  return null;
}
