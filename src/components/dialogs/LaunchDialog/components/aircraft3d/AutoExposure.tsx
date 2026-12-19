import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { BloomEffect } from 'postprocessing';
import {
  HalfFloatType,
  type Object3D,
  type PerspectiveCamera,
  Quaternion,
  ShaderMaterial,
  type Texture,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Milliseconds } from '@/types/units';
import { hideSurfaces } from './hallLight';
import { adapt, pixelLuminances, settledExposure, subjectWeights } from './metering';

/** The meter's views of one reading: the picture, the picture without its subject, the lens's glare. */
const BANDS = 3;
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
const METER_PX = 32;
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

interface AutoExposureProps {
  /** Set when the light changed (a door, a lamp, the hour): the scene is metered again. */
  dueRef: RefObject<boolean>;
  /** What the picture is of: the meter reads mostly off it (see `subjectWeights`). */
  subject: Object3D | null;
  /**
   * The view's glare pass: what the lens scatters over the picture reaches the sensor too, so the
   * meter reads its last picture along with the scene (see `meteredLuminance`).
   */
  glare: RefObject<BloomEffect | null>;
  /** Called on every frame in which the exposure changed. */
  onChanged?: () => void;
}

/**
 * The camera's automatic exposure: it meters what the camera sees, through the same lens, with
 * the aircraft counting most wherever it is in the frame (see `subjectWeights`: it is what the
 * picture is of), and brings that reading to middle grey (see `settledExposure`), adapting over a moment as
 * an eye does. Every light in the scene is in its real figure (see `photometry`), so this is the one
 * place the picture's brightness is set: a hall lit by its lamps, the same hall with the door
 * open on daylight, and the apron at noon or at night each come out as a camera would take them.
 */
export function AutoExposure({ dueRef, subject, glare, onChanged }: AutoExposureProps) {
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
  useEffect(
    () => () => {
      meter.dispose();
      glareCopy.dispose();
      gl.toneMappingExposure = 1;
    },
    [meter, glareCopy, gl]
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
    const wanted =
      dueRef.current ||
      moved > MOVED_SHARE * Math.max(1, at.length()) ||
      turned > TURNED_RAD ||
      (atRest && changed);
    if (wanted && (reading.current || frame - last.frame < METER_EVERY_MS)) {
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
      const first = goal.current === null;
      const both = pixels.current;
      const with_ = both.subarray(0, count);
      const without = both.subarray(count, 2 * count);
      const scattered = both.subarray(2 * count);
      const settle = () => {
        goal.current = settledExposure(
          pixelLuminances([with_]),
          subjectWeights(pixelLuminances([with_]), pixelLuminances([without])),
          pixelLuminances([scattered])
        );
      };
      const drawing = renderer.getRenderTarget();
      band(0);
      renderer.render(scene, camera);
      // The same view without the subject shows which pixels are its own. Its shadows stay
      // where they are: no shadow map is drawn again for this.
      const shadowsFollowed = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      const showAgain = hideSurfaces([subject]);
      band(1);
      renderer.render(scene, camera);
      showAgain();
      renderer.shadowMap.autoUpdate = shadowsFollowed;
      // The glare of the last frame drawn: none before the first, so that one is metered again.
      band(2);
      glareCopy.draw(renderer, glare.current);
      const area = [meter, 0, 0, width, BANDS * METER_PX, both] as const;
      const fetched = first
        ? (renderer.readRenderTargetPixels(...area), null)
        : renderer.readRenderTargetPixelsAsync(...area);
      renderer.setRenderTarget(drawing);
      if (first) {
        settle();
        if (goal.current !== null) renderer.toneMappingExposure = goal.current;
      } else {
        reading.current = true;
        void fetched
          ?.then(() => {
            if (!gone.current) settle();
          })
          .catch(() => undefined)
          .finally(() => {
            reading.current = false;
            if (!gone.current) invalidate();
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
    invalidate();
  });
  return null;
}
