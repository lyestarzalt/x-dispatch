import {
  HalfFloatType,
  NearestFilter,
  ShaderMaterial,
  type Texture,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Lays the six faces of a small cube picture side by side in one strip, so that reading the
 * cube back from the graphics card is one fetch instead of six: each fetch holds the window up
 * for about as long whatever its size. Every texel of every face lands on one texel of the
 * strip; which way up a face lies is not kept, so the strip serves for what does not depend on
 * it, such as the mean of the whole cube.
 */
export function createCubeStrip(facePx: number): {
  target: WebGLRenderTarget;
  /** Half floats, red green blue alpha, `6 * facePx` across and `facePx` high. */
  pixels: Uint16Array;
  /** Draws the cube into the strip. Leaves the renderer drawing to the strip. */
  draw: (gl: WebGLRenderer, cube: Texture) => void;
  dispose: () => void;
} {
  const target = new WebGLRenderTarget(6 * facePx, facePx, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const material = new ShaderMaterial({
    uniforms: { cube: { value: null as Texture | null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4( position.xy, 0.0, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform samplerCube cube;
      varying vec2 vUv;
      void main() {
        float across = vUv.x * 6.0;
        float face = floor( across );
        vec2 at = vec2( fract( across ), vUv.y ) * 2.0 - 1.0;
        vec3 towards =
          face < 0.5 ? vec3( 1.0, -at.y, -at.x ) :
          face < 1.5 ? vec3( -1.0, -at.y, at.x ) :
          face < 2.5 ? vec3( at.x, 1.0, at.y ) :
          face < 3.5 ? vec3( at.x, -1.0, -at.y ) :
          face < 4.5 ? vec3( at.x, -at.y, 1.0 ) :
          vec3( -at.x, -at.y, -1.0 );
        gl_FragColor = textureCube( cube, towards );
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new FullScreenQuad(material);
  return {
    target,
    pixels: new Uint16Array(6 * facePx * facePx * 4),
    draw: (gl, cube) => {
      if (material.uniforms.cube) material.uniforms.cube.value = cube;
      gl.setRenderTarget(target);
      quad.render(gl);
    },
    dispose: () => {
      target.dispose();
      material.dispose();
      quad.dispose();
    },
  };
}
