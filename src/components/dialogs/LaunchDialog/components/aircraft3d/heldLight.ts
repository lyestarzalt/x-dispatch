import { Pass } from 'postprocessing';
import {
  NoBlending,
  type WebGLRenderTarget as RenderTarget,
  ShaderMaterial,
  type Texture,
  Uniform,
  type WebGLRenderer,
} from 'three';

/** The largest value a half-float buffer holds. */
export const BRIGHTEST_HELD = 65504;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}
`;
const FRAGMENT = /* glsl */ `
uniform sampler2D inputBuffer;
varying vec2 vUv;
void main() {
	vec3 color = texture2D( inputBuffer, vUv ).rgb;
	// No number at all: nothing is known of the pixel, so it gives no light.
	if ( isnan( color.r ) ) color.r = 0.0;
	if ( isnan( color.g ) ) color.g = 0.0;
	if ( isnan( color.b ) ) color.b = 0.0;
	// More than the buffer holds: the most it holds.
	gl_FragColor = vec4( clamp( color, 0.0, ${BRIGHTEST_HELD}.0 ), 1.0 );
}
`;

/**
 * Keeps every pixel of the drawn scene a number the effects can work with, before any of them
 * reads it. A surface's shading can come out as no number (a division by zero in one pixel), and
 * a lamp's face can pass what the buffer holds and read back as infinity. One such pixel is
 * invisible by itself, but the glare pass spreads it over a block of the picture and the still
 * picture then keeps it, which shows as black boxes. Game engines run the same step for the same
 * reason. It goes first in the chain.
 */
export class HeldLightPass extends Pass {
  private readonly material = new ShaderMaterial({
    uniforms: { inputBuffer: new Uniform<Texture | null>(null) },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: NoBlending,
  });

  constructor() {
    super('HeldLightPass');
    this.fullscreenMaterial = this.material;
  }

  override render(renderer: WebGLRenderer, input: RenderTarget, output: RenderTarget): void {
    const uniform = this.material.uniforms.inputBuffer;
    if (uniform) uniform.value = input.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : output);
    renderer.render(this.scene, this.camera);
  }
}
