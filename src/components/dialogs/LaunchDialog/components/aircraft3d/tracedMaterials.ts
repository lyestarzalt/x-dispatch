import {
  DataTexture,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  ShaderMaterial,
  type Texture,
  UnsignedByteType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { LACQUER_FROM_GLOSS, XPLANE_PACKING, type XPlanePacking } from './buildAircraft';

/** A repacked map is no larger than this on a side: it is read back from the graphics card. */
const MOST_PX = 2048;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;
/**
 * X-Plane's maps (see `xplanePacking`) written out as the two a standard material reads: the
 * normal with its Z rebuilt, and lacquer, roughness and metalness in red, green and blue. Gloss
 * and metalness are each one channel of a map, picked by a mask; a mask of zeros is a surface
 * without that map (no gloss: rough; no metalness: none). A map stored the other way up from
 * the one the result is laid out as is read turned over.
 */
const FRAGMENT = /* glsl */ `
uniform sampler2D packed;
uniform sampler2D glossMap;
uniform sampler2D metalMap;
uniform vec4 glossMask;
uniform vec4 metalMask;
uniform float glossTurned;
uniform float metalTurned;
uniform float surface;
uniform float upsideDown;
uniform vec2 lacquerFrom;
varying vec2 vUv;
vec2 turned( float by ) {
	return vec2( vUv.x, mix( vUv.y, 1.0 - vUv.y, by ) );
}
void main() {
	vec4 texel = texture2D( packed, vUv );
	if ( surface > 0.5 ) {
		float gloss = dot( texture2D( glossMap, turned( glossTurned ) ), glossMask );
		float metalness = dot( texture2D( metalMap, turned( metalTurned ) ), metalMask );
		float lacquer = smoothstep( lacquerFrom.x, lacquerFrom.y, gloss ) * ( 1.0 - metalness );
		gl_FragColor = vec4( lacquer, 1.0 - gloss, metalness, 1.0 );
	} else {
		vec2 tilt = texel.xy * 2.0 - 1.0;
		float outward = sqrt( max( 0.0, 1.0 - dot( tilt, tilt ) ) );
		tilt.y *= 1.0 - 2.0 * upsideDown;
		gl_FragColor = vec4( vec3( tilt, outward ) * 0.5 + 0.5, 1.0 );
	}
}
`;

/**
 * Makes, for a path tracer, the materials the preview draws with shaders of its own: a tracer
 * reads a material's maps as three.js packs them and knows nothing of the patches.
 */
export function createTracedMaterials(gl: WebGLRenderer): {
  /** The material to trace in place of this one: itself, unless it carries X-Plane's packing. */
  of: (material: MeshStandardMaterial) => MeshStandardMaterial;
  dispose: () => void;
} {
  const repack = new ShaderMaterial({
    uniforms: {
      packed: { value: null as Texture | null },
      glossMap: { value: null as Texture | null },
      metalMap: { value: null as Texture | null },
      glossMask: { value: new Vector4() },
      metalMask: { value: new Vector4() },
      glossTurned: { value: 0 },
      metalTurned: { value: 0 },
      surface: { value: 0 },
      upsideDown: { value: 0 },
      lacquerFrom: { value: new Vector2(...LACQUER_FROM_GLOSS) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(repack);
  const made = new Map<string, { normal: DataTexture | null; surface: DataTexture }>();
  const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>();

  const write = (source: Texture, widthPx: number, heightPx: number, surface: boolean) => {
    const target = new WebGLRenderTarget(widthPx, heightPx, { depthBuffer: false });
    if (repack.uniforms.surface) repack.uniforms.surface.value = surface ? 1 : 0;
    gl.setRenderTarget(target);
    quad.render(gl);
    const pixels = new Uint8Array(widthPx * heightPx * 4);
    gl.readRenderTargetPixels(target, 0, 0, widthPx, heightPx, pixels);
    target.dispose();
    const texture = new DataTexture(pixels, widthPx, heightPx, RGBAFormat, UnsignedByteType);
    // Laid out as the map it came from, so the same placing on the model holds.
    texture.colorSpace = NoColorSpace;
    texture.wrapS = source.wrapS;
    texture.wrapT = source.wrapT;
    texture.repeat.copy(source.repeat);
    texture.offset.copy(source.offset);
    texture.minFilter = texture.magFilter = source.magFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const mask = (channel: XPlanePacking['gloss']) =>
    new Vector4(
      Number(channel === 'r'),
      Number(channel === 'g'),
      Number(channel === 'b'),
      Number(channel === 'a')
    );
  const repacked = (material: MeshStandardMaterial, packing: XPlanePacking) => {
    const glossMap = packing.gloss ? material.roughnessMap : null;
    const metalMap = packing.metalness ? material.metalnessMap : null;
    // The result is laid out as the normal map, or as the gloss map where there is none.
    const source = material.normalMap ?? glossMap ?? metalMap;
    if (!source) return null;
    const key = [
      material.normalMap?.uuid,
      glossMap?.uuid,
      packing.gloss,
      metalMap?.uuid,
      packing.metalness,
    ].join('|');
    let maps = made.get(key);
    if (!maps) {
      const image = source.image as { width: number; height: number };
      const scale = Math.min(1, MOST_PX / Math.max(image.width, image.height));
      const widthPx = Math.max(1, Math.round(image.width * scale));
      const heightPx = Math.max(1, Math.round(image.height * scale));
      const { uniforms } = repack;
      const otherWayUp = (map: Texture | null) =>
        map && Math.sign(map.repeat.y) !== Math.sign(source.repeat.y) ? 1 : 0;
      if (uniforms.packed) uniforms.packed.value = source;
      if (uniforms.glossMap) uniforms.glossMap.value = glossMap ?? source;
      if (uniforms.metalMap) uniforms.metalMap.value = metalMap ?? source;
      if (uniforms.glossMask) uniforms.glossMask.value = mask(glossMap ? packing.gloss : null);
      if (uniforms.metalMask) uniforms.metalMask.value = mask(metalMap ? packing.metalness : null);
      if (uniforms.glossTurned) uniforms.glossTurned.value = otherWayUp(glossMap);
      if (uniforms.metalTurned) uniforms.metalTurned.value = otherWayUp(metalMap);
      // A map stored top row first is placed upside down on the model (see `decodeDds`); a
      // tracer works its surface directions out from the model's own coordinates, which run
      // the other way up, so the normal's Y is turned to match.
      if (uniforms.upsideDown) uniforms.upsideDown.value = source.repeat.y < 0 ? 1 : 0;
      const drawnTo = gl.getRenderTarget();
      maps = {
        normal: material.normalMap ? write(source, widthPx, heightPx, false) : null,
        surface: write(source, widthPx, heightPx, true),
      };
      gl.setRenderTarget(drawnTo);
      made.set(key, maps);
    }
    return maps;
  };

  return {
    of: (material) => {
      const packing = material.userData[XPLANE_PACKING] as XPlanePacking | undefined;
      if (!packing) return material;
      let copy = copies.get(material);
      if (!copy) {
        const maps = repacked(material, packing);
        if (!maps) return material;
        copy = material.clone();
        copy.normalMap = maps.normal;
        copy.roughnessMap = packing.gloss ? maps.surface : null;
        copy.metalnessMap = packing.metalness ? maps.surface : null;
        if (packing.lacquer) (copy as MeshPhysicalMaterial).clearcoatMap = maps.surface;
        copies.set(material, copy);
      }
      return copy;
    },
    dispose: () => {
      quad.dispose();
      repack.dispose();
      for (const copy of copies.values()) copy.dispose();
      for (const maps of made.values()) {
        maps.normal?.dispose();
        maps.surface.dispose();
      }
    },
  };
}
