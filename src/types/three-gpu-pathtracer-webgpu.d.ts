/** The part of the WebGPU path tracer the app uses; the package ships no types for it. */
declare module 'three-gpu-pathtracer/webgpu' {
  import type { Camera, Scene } from 'three';
  import type { RenderTarget, WebGPURenderer } from 'three/webgpu';

  export interface PathTracerProgressEvent {
    type: 'progress';
    stage: 'building' | 'compiling' | 'rendering' | 'denoising';
    progress: number | null;
  }

  export class OIDNDenoiser {
    constructor(options: { initUNetFromURL: (...args: never[]) => unknown; auxWeightsUrl: string });
    addEventListener(type: 'error', listener: (event: { error: Error }) => void): void;
  }

  export class WebGPUPathTracer {
    constructor(renderer: WebGPURenderer);
    maxSamples: number;
    maxBounces: number;
    frameBudget: number;
    targetFrameTime: number;
    dynamicLowRes: boolean;
    pause: boolean;
    renderDelay: number;
    fadeDuration: number;
    readonly complete: boolean;
    setDenoiser(denoiser: OIDNDenoiser | null): void;
    setScene(scene: Scene, camera: Camera): Promise<void>;
    renderSample(): void;
    /** Draws the finished picture into a target as linear light, or onto the canvas when null. */
    renderTo(target: RenderTarget | null, options?: { resize?: boolean }): void;
    addEventListener(type: 'progress', listener: (event: PathTracerProgressEvent) => void): void;
    addEventListener(type: 'complete', listener: () => void): void;
    dispose(): void;
  }
}
