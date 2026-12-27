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
/**
 * Frames a picture gathered again under a camera that stands still fades in over when nothing in
 * it is blurred (see `start`): short, so a part or a light that keeps changing is followed
 * closely, and the copies a lens leaves in the first frames are not an issue without one.
 */
export const REGATHER_FADE_FRAMES = 6;
/** The most frames one still picture is given, however wide its blur: a quarter of a minute. */
export const MOST_STILL_FRAMES = 480;
/** How far apart, in pixels, the lens points may leave their copies of what is out of focus. */
const COPY_SPACING_PX = 2;

/**
 * Frames a still picture needs when its widest blur is this many pixels across. Each frame
 * looks through one point of the lens and so draws one copy of whatever is out of focus; the
 * copies fill the blur's disc, and enough are needed for neighbours to merge. Even, as
 * `STILL_FRAMES` is.
 */
export function framesForBlur(blurPx: number): number {
  const copies = Math.ceil((Math.PI / 4) * (blurPx / COPY_SPACING_PX) ** 2);
  return Math.min(MOST_STILL_FRAMES, Math.max(STILL_FRAMES, copies + (copies % 2)));
}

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
 * camera rests it gathers frames into their running mean and shows that instead (`STILL_FRAMES`
 * of them, or as many as a wide blur needs, see `framesForBlur`):
 * with the camera nudged within a pixel and the lamps moved over their faces from frame to
 * frame, the mean has smooth edges, soft shadows and no grain. A frame costs what it always
 * does, so the picture simply settles over the half second after the camera stops: the mean is
 * faded in over the frame the camera stopped on during the first `STILL_FRAMES`. A picture that
 * takes more goes on getting smoother where it is blurred; what is in focus is done by then.
 *
 * A light that flashes would never let the picture settle, so it stays dark while the frames
 * are gathered. Afterwards two more frames are drawn from one place, without the light and with
 * it, and what it added is kept (`captureFlash`): the flash is then laid over the still picture
 * whenever the light is on (`showFlashes`), glow, bloom and reflection included. Both come from
 * one state of the camera and the lens, so nothing but the light differs between them; taken
 * against a frame gathered earlier, the lens and jitter between the two were added to the whole
 * picture at every flash.
 */
export class StillFramePass extends Pass {
  private gatheringNow = false;
  private gathered = 0;
  private wanted = STILL_FRAMES;
  // Not readonly: a change of size hands the finished mean over as the picture to fade from.
  private mean = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  /**
   * The picture the mean fades in over: the last frame passed on when the camera stopped, or the
   * picture shown when a still was gathered again (see `start`). It keeps its own size.
   */
  private held = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private holding = false;
  /** Frames the mean is faded in over. */
  private fade = STILL_FRAMES;
  /**
   * Set when a still was started again over the one shown: the share the mean was faded in to
   * over the held picture, to keep that picture as it was (see `keepShownPicture`).
   */
  private keepShare: number | null = null;
  /** A frame drawn without a flash, to tell what the flash adds to the same frame. */
  private readonly last = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  /** The flash whose frame without it is in `last`. */
  private unlitFor: 0 | 1 | null = null;
  private readonly flashes = [0, 1].map(
    () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  );
  private readonly captured = [false, false];
  private capturing: 0 | 1 | null = null;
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

  /** How much of the still is gathered, 0 to 1. */
  get share(): number {
    return Math.min(1, this.gathered / this.wanted);
  }

  get complete(): boolean {
    return this.gatheringNow && this.gathered >= this.wanted;
  }

  /**
   * Starts a picture, or starts it again when what was gathered no longer matches the scene.
   * `frames` is how many it takes (see `framesForBlur`). With `keepShown`, for a scene that
   * changed under a camera standing still, the picture on screen stays and the new one fades in
   * over it in `fadeFrames`; without it the new one fades in over the last frame passed on.
   */
  start(frames = STILL_FRAMES, keepShown = false, fadeFrames = STILL_FRAMES): void {
    this.keepShare =
      keepShown && this.gatheringNow && this.gathered > 0
        ? this.holding
          ? Math.min(1, this.gathered / this.fade)
          : 1
        : null;
    this.fade = Math.max(1, fadeFrames);
    this.wanted = frames;
    this.gatheringNow = true;
    this.gathered = 0;
    this.captured.fill(false);
    this.capturing = null;
    this.unlitFor = null;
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

  /** Whether the frame drawn for this flash's capture is to have it lit (see `captureFlash`). */
  flashLit(index: 0 | 1): boolean {
    return this.unlitFor === index;
  }

  /**
   * The next frame is drawn for this flash: first without it, kept to subtract, then the same
   * frame with it (`flashLit` says which), and what that adds is kept.
   */
  captureFlash(index: 0 | 1): void {
    this.capturing = index;
  }

  /** Back to passing frames on. */
  stop(): void {
    this.gatheringNow = false;
  }

  /**
   * Out of the chain while the camera moves: passing each moving frame on cost a full-screen
   * copy into the held picture and another into the chain's next buffer, every frame.
   */
  sleep(): void {
    this.gatheringNow = false;
    this.enabled = false;
  }

  /**
   * Back in the chain once the camera rests. What it held is from before the camera moved, so
   * a frame must pass through (`holdsFrame`) before a still fades in over it.
   */
  wake(): void {
    this.enabled = true;
    this.holding = false;
  }

  /** Whether the held picture is the last frame passed on, for a still to fade in over. */
  get holdsFrame(): boolean {
    return this.holding;
  }

  override render(renderer: WebGLRenderer, input: RenderTarget, output: RenderTarget): void {
    if (this.keepShare !== null) this.keepShownPicture(renderer, this.keepShare);
    if (this.gatheringNow && this.gathered < this.wanted) {
      // Blending the frame in at 1/n keeps the target at the mean of the n frames so far.
      this.gathered += 1;
      this.draw(renderer, input.texture, this.mean, 1 / this.gathered);
    } else if (this.capturing !== null && this.complete) {
      const index = this.capturing;
      this.capturing = null;
      if (this.unlitFor !== index) {
        this.draw(renderer, input.texture, this.last, 1);
        this.unlitFor = index;
      } else {
        const kept = this.flashes[index];
        if (kept) this.draw(renderer, input.texture, kept, 1, [1, 0, 0]);
        this.captured[index] = true;
        this.unlitFor = null;
      }
    }
    const screen = this.renderToScreen ? null : output;
    if (!this.gatheringNow) {
      const { width, height } = input;
      if (width && height && (this.held.width !== width || this.held.height !== height)) {
        this.held.setSize(width, height);
      }
      this.draw(renderer, input.texture, this.held, 1);
      this.holding = true;
      this.draw(renderer, input.texture, screen, 1);
      return;
    }
    if (this.holding && this.gathered < this.fade) {
      // The mean of the first few frames is not yet a picture: each looked through another
      // point of the lens, so what is out of focus stands in a different place in each. It
      // is faded in over the picture the camera stopped on, over the first `fade` frames.
      this.draw(renderer, this.held.texture, screen, 1);
      this.draw(renderer, this.mean.texture, screen, this.gathered / this.fade);
      return;
    }
    const over = this.complete
      ? [0, 1].map((i) => (this.flash[i] && this.captured[i] ? 1 : 0))
      : [0, 0];
    this.draw(renderer, this.mean.texture, screen, 1, [0, over[0] ?? 0, over[1] ?? 0]);
  }

  /**
   * Writes the picture shown before a restart into the held one: the mean over the held picture
   * at the `share` it was faded in to, as the screen had them. Read before the first frame of the
   * new still is blended in, which overwrites the mean.
   */
  private keepShownPicture(renderer: WebGLRenderer, share: number): void {
    this.keepShare = null;
    this.draw(renderer, this.mean.texture, this.held, share);
    this.holding = true;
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
    // The canvas changes size as the camera comes to rest (see `pixelRatioFor`). What was on
    // screen stays to fade from: the held picture while the mean was still fading in over it,
    // the mean itself once it was all that showed. Dropping both put the first frames gathered
    // at the new size on screen alone, a visible jump at every stop.
    if (this.gatheringNow && this.gathered > 0 && (!this.holding || this.gathered >= this.fade)) {
      [this.mean, this.held] = [this.held, this.mean];
      this.holding = true;
    }
    this.keepShare = null;
    for (const target of [this.mean, this.last, ...this.flashes]) target.setSize(width, height);
    this.gathered = 0;
    this.captured.fill(false);
    this.unlitFor = null;
  }

  override dispose(): void {
    for (const target of [this.mean, this.held, this.last, ...this.flashes]) target.dispose();
    super.dispose();
  }
}
