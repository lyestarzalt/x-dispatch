import { Pass } from 'postprocessing';
import {
  HalfFloatType,
  NoBlending,
  NormalBlending,
  type WebGLRenderTarget as RenderTarget,
  ShaderMaterial,
  type Texture,
  Uniform,
  Vector3,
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
uniform sampler2D less;
uniform sampler2D flashA;
uniform sampler2D flashB;
uniform vec3 parts;
uniform float opacity;
varying vec2 vUv;
void main() {
	vec3 color = texture2D( inputBuffer, vUv ).rgb;
	if ( parts.x > 0.0 ) color = max( color - texture2D( less, vUv ).rgb, 0.0 );
	if ( parts.y > 0.0 ) color += texture2D( flashA, vUv ).rgb;
	if ( parts.z > 0.0 ) color += texture2D( flashB, vUv ).rgb;
	gl_FragColor = vec4( color, opacity );
	#include <colorspace_fragment>
}
`;

/**
 * The last step of the effect chain. While the camera moves it passes each frame on. Once the
 * camera rests it gathers `STILL_FRAMES` frames into their running mean and shows that instead:
 * with the camera nudged within a pixel and the lamps moved over their faces from frame to
 * frame, the mean has smooth edges, soft shadows and no grain. A frame costs what it always
 * does, so the picture simply settles over the half second after the camera stops.
 *
 * A light that flashes would never let the picture settle, so it stays dark while the frames
 * are gathered. Afterwards one more frame is drawn with it lit, from the same place as the last
 * one gathered, and what it added to that frame is kept (`captureFlash`): the flash is then laid
 * over the still picture whenever the light is on (`flash`), glow, bloom and reflection included.
 */
export class StillFramePass extends Pass {
  private gatheringNow = false;
  private gathered = 0;
  private readonly mean = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  /** The last frame gathered, to tell what a flash adds to it. */
  private readonly last = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly flashes = [0, 1].map(
    () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  );
  private readonly captured = [false, false];
  private capturing: number | null = null;
  private readonly flash = [false, false];
  private readonly material = new ShaderMaterial({
    uniforms: {
      inputBuffer: new Uniform<Texture | null>(null),
      less: new Uniform<Texture | null>(null),
      flashA: new Uniform<Texture | null>(null),
      flashB: new Uniform<Texture | null>(null),
      parts: new Uniform(new Vector3()),
      opacity: new Uniform(1),
    },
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
    this.captured.fill(false);
    this.capturing = null;
  }

  /** Which of the two flashes are laid over the still picture. */
  showFlashes(first: boolean, second: boolean): void {
    this.flash[0] = first;
    this.flash[1] = second;
  }

  /** Whether the still picture has this flash to lay over it. */
  hasFlash(index: 0 | 1): boolean {
    return this.captured[index] === true;
  }

  /** The next frame is the last one gathered again, with this flash lit: keep what it adds. */
  captureFlash(index: 0 | 1): void {
    this.capturing = index;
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
      if (this.gathered === STILL_FRAMES) this.draw(renderer, input.texture, this.last, 1);
    } else if (this.capturing !== null && this.complete) {
      const kept = this.flashes[this.capturing];
      if (kept) this.draw(renderer, input.texture, kept, 1, [1, 0, 0]);
      this.captured[this.capturing] = true;
      this.capturing = null;
    }
    const screen = this.renderToScreen ? null : output;
    if (!this.gatheringNow) {
      this.draw(renderer, input.texture, screen, 1);
      return;
    }
    const over = this.complete
      ? [0, 1].map((i) => (this.flash[i] && this.captured[i] ? 1 : 0))
      : [0, 0];
    this.draw(renderer, this.mean.texture, screen, 1, [0, over[0] ?? 0, over[1] ?? 0]);
  }

  private draw(
    renderer: WebGLRenderer,
    texture: Texture,
    target: RenderTarget | null,
    opacity: number,
    parts: [number, number, number] = [0, 0, 0]
  ): void {
    const { uniforms } = this.material;
    // Only what this draw reads is bound: a target cannot be read while it is drawn to.
    uniforms.less!.value = parts[0] > 0 ? this.last.texture : null;
    uniforms.flashA!.value = parts[1] > 0 ? (this.flashes[0]?.texture ?? null) : null;
    uniforms.flashB!.value = parts[2] > 0 ? (this.flashes[1]?.texture ?? null) : null;
    (uniforms.parts!.value as Vector3).set(...parts);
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
    for (const target of [this.mean, this.last, ...this.flashes]) target.setSize(width, height);
    this.gathered = 0;
    this.captured.fill(false);
  }

  override dispose(): void {
    for (const target of [this.mean, this.last, ...this.flashes]) target.dispose();
    super.dispose();
  }
}
