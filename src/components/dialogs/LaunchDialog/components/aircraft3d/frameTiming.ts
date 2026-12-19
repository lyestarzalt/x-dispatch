import { type Light, type Mesh, type Object3D, Vector3 } from 'three';
import type { PlacedObject } from '@/types/aircraftModel';
import type { Degrees, Meters, Milliseconds, Nits } from '@/types/units';
import type { EntryMark } from './entryTiming';

/** One frame of the preview, as the developer panel's probe measured it. */
export interface FrameSample {
  /** Time on the main thread from the frame's first callback to its last, read-backs included. */
  cpuMs: Milliseconds;
  /** Time the graphics card spent on the frame: null until its timer reports, or with no timer. */
  gpuMs: Milliseconds | null;
  drawCalls: number;
  triangles: number;
}

/** The frames the panel's graph and figures are drawn from: about two seconds of turning. */
export const FRAMES_KEPT = 120;

/** The last `FRAMES_KEPT` frames, oldest first. */
export class FrameLog {
  private readonly kept: FrameSample[] = [];

  add(sample: FrameSample): void {
    if (this.kept.length >= FRAMES_KEPT) this.kept.shift();
    this.kept.push(sample);
  }

  get samples(): readonly FrameSample[] {
    return this.kept;
  }
}

/** The middle and the 90th-percentile value, or null when there are none. */
export function spread(values: readonly number[]): { median: number; p90: number } | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return { median: at(0.5) ?? 0, p90: at(0.9) ?? 0 };
}

/** What the scene holds, as far as drawing it costs. */
export interface SceneCensus {
  meshes: number;
  /** Meshes that are visible, with every parent visible too. */
  shownMeshes: number;
  /** Lights by their three.js kind (`SpotLight`, `RectAreaLight`, ...). */
  lights: Record<string, number>;
  /** Lights that draw a shadow map. */
  shadowLights: number;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

function isLight(object: Object3D): object is Light {
  return (object as Light).isLight === true;
}

export function sceneCensus(root: Object3D): SceneCensus {
  const census: SceneCensus = { meshes: 0, shownMeshes: 0, lights: {}, shadowLights: 0 };
  root.traverse((object) => {
    if (isMesh(object)) census.meshes += 1;
    if (!isLight(object)) return;
    census.lights[object.type] = (census.lights[object.type] ?? 0) + 1;
    if (object.castShadow) census.shadowLights += 1;
  });
  root.traverseVisible((object) => {
    if (isMesh(object)) census.shownMeshes += 1;
  });
  return census;
}

/** Whole frames timed with nothing else changing, the graphics card waited for after each. */
export interface FrameBench {
  medianMs: Milliseconds;
  p90Ms: Milliseconds;
  frames: number;
}

/** What the preview tells the developer panel when it asks. */
export interface PreviewReading {
  card: string | null;
  widthPx: number;
  heightPx: number;
  pixelRatio: number;
  frames: readonly FrameSample[];
  /** Whether the frames carry the graphics card's own time (see `gpuTimerKind`). */
  gpuTimer: GpuTimerKind;
  geometries: number;
  textures: number;
  programs: number;
  census: SceneCensus;
  exposure: number;
  /** The scene brightness the camera exposes for. */
  exposedNits: Nits;
  fieldOfView: Degrees;
  cameraDistance: Meters;
  plan: ScenePlan;
  /** The steps of getting into the preview, as far as they have come (see `entryTiming`). */
  entry: EntryMark[];
}

/** One thing standing in the scene, as the box around it on the ground, in the scene's space. */
export interface PlanBox {
  name: string;
  minX: Meters;
  maxX: Meters;
  minZ: Meters;
  maxZ: Meters;
}

/** The scene seen from straight above: what stands where, and the camera. */
export interface ScenePlan {
  boxes: PlanBox[];
  camera: {
    x: Meters;
    z: Meters;
    /** The way it looks, as a unit vector on the ground. */ toX: number;
    toZ: number;
  };
}

/**
 * Every object a scene's parts were tagged with (`userData.placed`, see `PlacedObject`), where
 * it stands now. Hidden parts are left out.
 */
export function scenePlan(scene: Object3D, camera: Object3D): ScenePlan {
  const boxes: PlanBox[] = [];
  const corner = new Vector3();
  scene.updateMatrixWorld();
  scene.traverseVisible((part) => {
    const placed = part.userData.placed as PlacedObject[] | undefined;
    if (!placed) return;
    for (const { object, min, max } of placed) {
      const box = {
        name: object,
        minX: Infinity,
        maxX: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
      };
      for (const x of [min[0], max[0]]) {
        for (const z of [min[1], max[1]]) {
          corner.set(x, 0, z).applyMatrix4(part.matrixWorld);
          box.minX = Math.min(box.minX, corner.x);
          box.maxX = Math.max(box.maxX, corner.x);
          box.minZ = Math.min(box.minZ, corner.z);
          box.maxZ = Math.max(box.maxZ, corner.z);
        }
      }
      boxes.push(box);
    }
  });
  camera.getWorldDirection(corner);
  const flat = Math.hypot(corner.x, corner.z) || 1;
  return {
    boxes,
    camera: {
      x: camera.position.x,
      z: camera.position.z,
      toX: corner.x / flat,
      toZ: corner.z / flat,
    },
  };
}

/** The preview's side of the developer panel, while the panel is open. */
export interface PreviewProbe {
  read: () => PreviewReading;
  /** Times `frames` whole frames, the camera taken as moving (`moving`) or as it is now. */
  bench: (frames: number, moving: boolean) => Promise<FrameBench>;
}

/**
 * - `frames`: the card times each frame (`EXT_disjoint_timer_query_webgl2`).
 * - `metal`: ANGLE on Metal, every Mac, answers a timer query with the sum of its command buffers'
 *   own times, and Apple's graphics cards run them overlapped: one frame read 64 ms of it in 44 ms
 *   of wall time (M4, 2026-12-17). That is not the frame's time, so it is not taken.
 * - `none`: the browser offers no timer.
 */
export type GpuTimerKind = 'frames' | 'metal' | 'none';

export function gpuTimerKind(card: string | null, hasTimer: boolean): GpuTimerKind {
  if (!hasTimer) return 'none';
  return card?.includes('Metal') ? 'metal' : 'frames';
}

interface TimedFrame {
  query: WebGLQuery;
  sample: FrameSample;
}

/**
 * Times frames on the graphics card itself, where the browser offers a timer. One query spans a
 * whole frame, every pass of it, and is read once the card has finished, a frame or more later.
 */
export class GpuTimer {
  private readonly context: WebGL2RenderingContext | null;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly waiting: TimedFrame[] = [];
  private running: TimedFrame | null = null;

  readonly kind: GpuTimerKind;

  constructor(context: WebGLRenderingContext | WebGL2RenderingContext, card: string | null) {
    // Timer queries are WebGL 2's; three.js draws only with WebGL 2.
    this.context = context instanceof WebGL2RenderingContext ? context : null;
    const timer = this.context?.getExtension('EXT_disjoint_timer_query_webgl2') ?? null;
    this.kind = gpuTimerKind(card, timer !== null);
    this.timer = this.kind === 'frames' ? timer : null;
  }

  begin(sample: FrameSample): void {
    const { context, timer } = this;
    if (!context || !timer || this.running) return;
    const query = context.createQuery();
    context.beginQuery(timer.TIME_ELAPSED_EXT, query);
    this.running = { query, sample };
  }

  end(): void {
    const { context, timer } = this;
    if (!context || !timer || !this.running) return;
    context.endQuery(timer.TIME_ELAPSED_EXT);
    this.waiting.push(this.running);
    this.running = null;
  }

  /** Reads the frames the card has finished. A disjoint (the card was interrupted) voids them. */
  collect(): void {
    const { context } = this;
    if (!context || !this.timer) return;
    const disjoint = Boolean(context.getParameter(this.timer.GPU_DISJOINT_EXT));
    for (let first = this.waiting[0]; first; first = this.waiting[0]) {
      if (!context.getQueryParameter(first.query, context.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) {
        const ns: number = context.getQueryParameter(first.query, context.QUERY_RESULT);
        first.sample.gpuMs = ns / 1e6;
      }
      context.deleteQuery(first.query);
      this.waiting.shift();
    }
  }

  dispose(): void {
    this.end();
    for (const { query } of this.waiting) this.context?.deleteQuery(query);
    this.waiting.length = 0;
  }
}
