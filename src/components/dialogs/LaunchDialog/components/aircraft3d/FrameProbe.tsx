import { useEffect, useRef } from 'react';
import { addAfterEffect, advance, useFrame, useThree } from '@react-three/fiber';
import type { PerspectiveCamera } from 'three';
import { sleep } from '@/lib/utils/async';
import { usePreviewDebugStore } from '@/stores/previewDebugStore';
import { entryTimeline } from './entryTiming';
import {
  type FrameBench,
  FrameLog,
  type FrameSample,
  GpuTimer,
  type PreviewReading,
  sceneCensus,
  scenePlan,
  spread,
} from './frameTiming';
import { exposedLuminance } from './metering';
import { cardName } from './previewStats';

/** Before every other frame callback, so the frame's figures cover all of it. */
const FRAME_START = -1000;
/** Frames drawn and not timed before a bench, for shaders and buffers to be ready. */
const BENCH_WARM_UP = 20;
/** A bench lets the page breathe this often, in frames. */
const BENCH_BREATHE = 10;
const BENCH_FRAME_MS = 1000 / 60;

interface FrameProbeProps {
  /** Tells the scene the camera is moving, as a drag does, for a bench of moving frames. */
  onMoving: () => void;
}

/**
 * The 3D preview's side of the developer panel's 3D tab, mounted only while that tab is open:
 * it times every frame on the main thread and, where the browser can, on the graphics card,
 * counts its draw calls, and runs benches. Nothing of it is in the preview otherwise.
 */
export function FrameProbe({ onMoving }: FrameProbeProps) {
  const get = useThree((state) => state.get);
  const setProbe = usePreviewDebugStore((state) => state.setProbe);
  const startFrame = useRef<(() => void) | null>(null);

  useEffect(() => {
    const { gl } = get();
    const log = new FrameLog();
    const card = cardName(gl.getContext());
    const timer = new GpuTimer(gl.getContext(), card);
    let current: { startMs: number; sample: FrameSample } | null = null;
    // Counted over the whole frame, every pass of it, not only its last render.
    gl.info.autoReset = false;
    gl.info.reset();
    startFrame.current = () => {
      timer.collect();
      gl.info.reset();
      const sample: FrameSample = { cpuMs: 0, gpuMs: null, drawCalls: 0, triangles: 0 };
      current = { startMs: performance.now(), sample };
      timer.begin(sample);
    };
    const stopAfter = addAfterEffect(() => {
      if (!current) return;
      const { startMs, sample } = current;
      current = null;
      timer.end();
      sample.cpuMs = performance.now() - startMs;
      sample.drawCalls = gl.info.render.calls;
      sample.triangles = gl.info.render.triangles;
      log.add(sample);
    });

    const bench = async (frames: number, moving: boolean): Promise<FrameBench> => {
      const state = get();
      const context = state.gl.getContext();
      const pixel = new Uint8Array(4);
      const times: number[] = [];
      let at = performance.now();
      for (let i = 0; i < BENCH_WARM_UP + frames; i++) {
        if (moving) onMoving();
        const start = performance.now();
        at += BENCH_FRAME_MS;
        advance(at, true, state);
        // Waits for the graphics card to finish the frame, so the time is the whole frame's.
        context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
        if (i >= BENCH_WARM_UP) times.push(performance.now() - start);
        if (i % BENCH_BREATHE === BENCH_BREATHE - 1) await sleep(0);
      }
      const { median, p90 } = spread(times) ?? { median: 0, p90: 0 };
      state.invalidate();
      return { medianMs: median, p90Ms: p90, frames };
    };

    const read = (): PreviewReading => {
      timer.collect();
      const { scene, camera, viewport } = get();
      const lens = camera as PerspectiveCamera;
      const context = gl.getContext();
      return {
        card,
        widthPx: context.drawingBufferWidth,
        heightPx: context.drawingBufferHeight,
        pixelRatio: viewport.dpr,
        frames: [...log.samples],
        gpuTimer: timer.kind,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        programs: gl.info.programs?.length ?? 0,
        census: sceneCensus(scene),
        exposure: gl.toneMappingExposure,
        exposedNits: exposedLuminance(gl.toneMappingExposure),
        fieldOfView: lens.fov,
        cameraDistance: lens.position.length(),
        plan: scenePlan(scene, camera),
        entry: entryTimeline.read(),
      };
    };

    setProbe({ read, bench });
    return () => {
      startFrame.current = null;
      stopAfter();
      timer.dispose();
      gl.info.autoReset = true;
      setProbe(null);
    };
  }, [get, setProbe, onMoving]);

  useFrame(() => startFrame.current?.(), FRAME_START);

  return null;
}
