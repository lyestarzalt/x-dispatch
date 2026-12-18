import {
  Color,
  DataUtils,
  HalfFloatType,
  NearestFilter,
  NoBlending,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Meters } from '@/types/units';

/** Height of the small picture the distances are read from. */
const RANGE_PX = 216;

/** The nearest and the farthest thing in view, as distances ahead of the camera. */
export interface DepthRange {
  nearest: Meters;
  /** `Infinity` where nothing at all is drawn. */
  farthest: Meters;
}

/** The nearest and farthest of the distances in a read-back picture (half floats, red channel). */
export function rangeOf(pixels: Uint16Array): DepthRange {
  let nearest = Infinity;
  let farthest = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const ahead = DataUtils.fromHalfFloat(pixels[i] ?? 0);
    // Cleared to nothing: no surface there, so the view runs on for ever.
    if (ahead <= 0) farthest = Infinity;
    else {
      if (ahead < nearest) nearest = ahead;
      if (ahead > farthest) farthest = ahead;
    }
  }
  return { nearest, farthest };
}

/**
 * Measures how near and how far the things in view are, by drawing the scene once into a small
 * picture whose every pixel holds the distance ahead of the camera. Drawn at the camera's own
 * near and far planes, so what the picture cuts off is cut off here too.
 */
export function createDepthRange(): {
  measure(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): DepthRange;
  dispose(): void;
} {
  const target = new WebGLRenderTarget(1, RANGE_PX, {
    type: HalfFloatType,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const material = new ShaderMaterial({
    vertexShader: /* glsl */ `
varying float vAhead;
void main() {
	#include <begin_vertex>
	#include <project_vertex>
	vAhead = - mvPosition.z;
}
`,
    fragmentShader: /* glsl */ `
varying float vAhead;
void main() {
	gl_FragColor = vec4( vAhead, 0.0, 0.0, 1.0 );
}
`,
    blending: NoBlending,
  });
  let pixels = new Uint16Array(0);
  const cleared = new Color();
  return {
    measure(renderer, scene, camera) {
      const width = Math.max(1, Math.round(RANGE_PX * camera.aspect));
      if (target.width !== width) target.setSize(width, RANGE_PX);
      if (pixels.length !== width * RANGE_PX * 4) pixels = new Uint16Array(width * RANGE_PX * 4);
      const drawing = renderer.getRenderTarget();
      const overridden = scene.overrideMaterial;
      const shadowsFollowed = renderer.shadowMap.autoUpdate;
      const background = scene.background;
      // Distances only: no shadow map is drawn again, and no backdrop is painted behind.
      renderer.shadowMap.autoUpdate = false;
      scene.overrideMaterial = material;
      scene.background = null;
      const clearedTo = renderer.getClearAlpha();
      renderer.getClearColor(cleared);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, RANGE_PX, pixels);
      renderer.setClearColor(cleared, clearedTo);
      scene.background = background;
      scene.overrideMaterial = overridden;
      renderer.shadowMap.autoUpdate = shadowsFollowed;
      renderer.setRenderTarget(drawing);
      return rangeOf(pixels);
    },
    dispose() {
      target.dispose();
      material.dispose();
    },
  };
}
