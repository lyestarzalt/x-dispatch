import { Pass } from 'postprocessing';
import {
  HalfFloatType,
  NoBlending,
  NormalBlending,
  type WebGLRenderTarget as RenderTarget,
  ShaderMaterial,
  type Texture,
  Uniform,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/** Frames that make one still picture: even, so both lamps of a pair light as many. */
export const STILL_FRAMES = 24;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}
`;
const FRAGMENT = /* glsl */ `
uniform sampler2D inputBuffer;
uniform float opacity;
varying vec2 vUv;
void main() {
	gl_FragColor = vec4( texture2D( inputBuffer, vUv ).rgb, opacity );
	#include <colorspace_fragment>
}
`;

/**
 * The last step of the effect chain. While the camera moves it passes each frame on. Once the
 * camera rests it gathers `STILL_FRAMES` frames into their running mean and shows that instead:
 * with the camera nudged within a pixel and the lamps moved over their faces from frame to
 * frame, the mean has smooth edges, soft shadows and no grain. A frame costs what it always
 * does, so the picture simply settles over the half second after the camera stops.
 */
export class StillFramePass extends Pass {
  private gatheringNow = false;
  private gathered = 0;
  private readonly mean = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly material = new ShaderMaterial({
    uniforms: { inputBuffer: new Uniform<Texture | null>(null), opacity: new Uniform(1) },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: true,
  });

  constructor() {
    super('StillFramePass');
    this.fullscreenMaterial = this.material;
  }

  /** Whether frames are being gathered (and their mean shown) or passed on. */
  get gathering(): boolean {
    return this.gatheringNow;
  }

  /** Frames gathered so far. */
  get frames(): number {
    return this.gathered;
  }

  get complete(): boolean {
    return this.gatheringNow && this.gathered >= STILL_FRAMES;
  }

  /** Starts a picture, or starts it again when what was gathered no longer matches the scene. */
  start(): void {
    this.gatheringNow = true;
    this.gathered = 0;
  }

  /** Back to passing frames on. */
  stop(): void {
    this.gatheringNow = false;
  }

  override render(renderer: WebGLRenderer, input: RenderTarget, output: RenderTarget): void {
    if (this.gatheringNow && this.gathered < STILL_FRAMES) {
      // Blending the frame in at 1/n keeps the target at the mean of the n frames so far.
      this.gathered += 1;
      this.draw(renderer, input.texture, this.mean, 1 / this.gathered);
    }
    const shown = this.gatheringNow ? this.mean.texture : input.texture;
    this.draw(renderer, shown, this.renderToScreen ? null : output, 1);
  }

  private draw(
    renderer: WebGLRenderer,
    texture: Texture,
    target: RenderTarget | null,
    opacity: number
  ): void {
    this.material.uniforms.inputBuffer!.value = texture;
    this.material.uniforms.opacity!.value = opacity;
    this.material.blending = opacity < 1 ? NormalBlending : NoBlending;
    // A frame blended into the mean must find the mean still there.
    const cleared = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = cleared;
  }

  override setSize(width: number, height: number): void {
    this.mean.setSize(width, height);
    this.gathered = 0;
  }

  override dispose(): void {
    this.mean.dispose();
    super.dispose();
  }
}
