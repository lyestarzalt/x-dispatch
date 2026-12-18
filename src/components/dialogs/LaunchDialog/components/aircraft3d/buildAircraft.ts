import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CompressedTexture,
  DoubleSide,
  FrontSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshPhysicalMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  ShaderChunk,
  Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { DDSLoader } from 'three/examples/jsm/loaders/DDSLoader.js';
import type { AircraftModel, AircraftModelTexture } from '@/types/aircraftModel';
import { lightFromHall } from './hallLight';
import { aimReflectionsAtRoom } from './roomReflections';
import { spotCoordsPerPixel } from './spotCoordsPerPixel';

/** Long side of a decoded PNG texture in pixels (DDS files arrive already cut to size). */
const MAX_PNG_PX = 2048;

/** Refractive index that gives X-Plane's reflectance: 0.04 for paint (1.5), 0.06 for glass (1.65). */
const IOR_PAINT = 1.5;
const IOR_GLASS = 1.65;
/**
 * Glass as X-Plane shades it (developer.x-plane.com, "The X-Plane 12 Material Model"): a
 * dielectric that reflects 6% head-on and more at a glancing angle, over a diffuse layer whose
 * texture alpha says how much tint covers what is behind the pane. The cabin behind it is not
 * drawn, so this unlit colour stands in for it: a dim room seen through the glass.
 */
const CABIN = new Color(0x2c3742);
const GLASS_ROUGHNESS = 0.04;
/**
 * Aircraft paint is a colour coat under a clear lacquer: the lacquer gives the sharp reflection of
 * the roof lights that a single rough layer blurs away. It covers what the gloss channel marks as
 * polished and leaves rubber, fabric and bare metal alone.
 */
const LACQUER_ROUGHNESS = 0.06;
export const LACQUER_FROM_GLOSS = [0.45, 0.8] as const;

export interface BuildOptions {
  /** The clear coat over glossy paint. Off for buildings. */
  lacquer?: boolean;
  /** Mirror reflections follow the room's walls. Off for the room itself. */
  roomReflections?: boolean;
}

/** A change to a material's shader, and the name its compiled program is cached under. */
interface ShaderPatch {
  name: string;
  apply: (shader: WebGLProgramParametersWithUniforms) => void;
}

function patchShader(material: MeshPhysicalMaterial, patches: ShaderPatch[]): void {
  if (patches.length === 0) return;
  material.onBeforeCompile = (shader) => patches.forEach((patch) => patch.apply(shader));
  const key = patches.map((patch) => patch.name).join('+');
  material.customProgramCacheKey = () => key;
}

const HALL_LIGHT: ShaderPatch = { name: 'hall-light', apply: lightFromHall };
const ROOM_REFLECTIONS: ShaderPatch = { name: 'room-reflections', apply: aimReflectionsAtRoom };
const SPOT_COORDS_PER_PIXEL: ShaderPatch = { name: 'spot-per-pixel', apply: spotCoordsPerPixel };

export interface BuiltAircraft {
  object: Group;
  /** Frees the GPU buffers and textures. */
  dispose: () => void;
}

async function decodePng(data: Uint8Array): Promise<Texture> {
  const blob = new Blob([data as BlobPart], { type: 'image/png' });
  const options: ImageBitmapOptions = {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  };
  let bitmap = await createImageBitmap(blob, options);
  const longSide = Math.max(bitmap.width, bitmap.height);
  if (longSide > MAX_PNG_PX) {
    const resizeWidth = Math.round((bitmap.width * MAX_PNG_PX) / longSide);
    const resizeHeight = Math.round((bitmap.height * MAX_PNG_PX) / longSide);
    bitmap.close();
    bitmap = await createImageBitmap(blob, {
      ...options,
      resizeWidth,
      resizeHeight,
      resizeQuality: 'high',
    });
  }
  const texture = new Texture(bitmap);
  texture.flipY = false; // flipped while decoding
  texture.addEventListener('dispose', () => bitmap.close());
  return texture;
}

function decodeDds(data: Uint8Array): Texture | null {
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const dds = new DDSLoader().parse(buffer as ArrayBuffer, true);
  if (dds.mipmaps.length === 0 || dds.format === null) return null;
  const texture = new CompressedTexture(
    dds.mipmaps as unknown as ImageData[],
    dds.width,
    dds.height,
    dds.format as CompressedTexture['format']
  );
  texture.minFilter = dds.mipmapCount > 1 ? LinearMipmapLinearFilter : LinearFilter;
  texture.magFilter = LinearFilter;
  // A DDS is stored top row first and cannot be flipped on upload, so its V is flipped here.
  texture.repeat.set(1, -1);
  texture.offset.set(0, 1);
  return texture;
}

export async function decodeTexture(
  source: AircraftModelTexture,
  srgb: boolean,
  anisotropy: number
): Promise<Texture | null> {
  const texture = source.format === 'dds' ? decodeDds(source.data) : await decodePng(source.data);
  if (!texture) return null;
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Under this key in its `userData`, a material says its normal map is packed X-Plane's way, for
 * whatever reads the material without running its shader (see `createTracedMaterials`).
 */
export const XPLANE_PACKING = 'xplanePacking';
export interface XPlanePacking {
  /** Blue is metalness. */
  metalness: boolean;
  /** Gloss shows as a coat of lacquer. */
  lacquer: boolean;
}

/**
 * X-Plane packs its normal map differently from three.js: red and green are the normal's X and Y
 * (Z is rebuilt), alpha is gloss, and blue is metalness when the OBJ says `NORMAL_METALNESS`.
 */
const XPLANE_NORMAL_PACKING: ShaderPatch = {
  name: 'xplane-normal-packing-lacquer',
  apply: (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_maps>',
        ShaderChunk.normal_fragment_maps.replace(
          'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
          'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 0.0, 1.0 - dot( mapN.xy, mapN.xy ) ) );'
        )
      )
      .replace(
        '#include <roughnessmap_fragment>',
        ShaderChunk.roughnessmap_fragment.replace('texelRoughness.g', '( 1.0 - texelRoughness.a )')
      )
      .replace(
        '#include <lights_physical_fragment>',
        ShaderChunk.lights_physical_fragment.replace(
          'material.clearcoat = clearcoat;',
          `material.clearcoat = clearcoat * smoothstep( ${LACQUER_FROM_GLOSS[0].toFixed(2)}, ${LACQUER_FROM_GLOSS[1].toFixed(2)}, texelRoughness.a ) * ( 1.0 - metalnessFactor );`
        )
      );
  },
};

const CABIN_GLSL = `vec3( ${CABIN.r.toFixed(4)}, ${CABIN.g.toFixed(4)}, ${CABIN.b.toFixed(4)} )`;
/** Lays the glass texture's tint over the cabin colour by its alpha, and makes the pane opaque. */
const GLASS_TINT: ShaderPatch = {
  name: 'xplane-glass-tint',
  apply: (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      ShaderChunk.map_fragment.replace(
        'diffuseColor *= sampledDiffuseColor;',
        `diffuseColor = vec4( mix( ${CABIN_GLSL}, sampledDiffuseColor.rgb, sampledDiffuseColor.a ), 1.0 );`
      )
    );
  },
};

/**
 * Turns a loaded model into meshes with X-Plane's material model: reflectance 0.04 with a normal
 * map, matte without one. Glass is a dielectric pane over an undrawn cabin (see `CABIN`).
 */
export async function buildAircraft(
  model: AircraftModel,
  anisotropy: number,
  { lacquer = true, roomReflections = true }: BuildOptions = {}
): Promise<BuiltAircraft> {
  const object = new Group();
  const disposables: { dispose: () => void }[] = [];
  const cache = new Map<string, Promise<Texture | null>>();
  const texture = (key: string | null, srgb: boolean): Promise<Texture | null> => {
    const source = key ? model.textures[key] : undefined;
    if (!key || !source) return Promise.resolve(null);
    let pending = cache.get(key);
    if (!pending) {
      pending = decodeTexture(source, srgb, anisotropy).catch(() => null);
      cache.set(key, pending);
    }
    return pending;
  };

  for (const part of model.parts) {
    const [map, normalMap] = await Promise.all([
      texture(part.texture, true),
      texture(part.normalMap, false),
    ]);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(part.normals, 3));
    geometry.setAttribute('uv', new BufferAttribute(part.uvs, 2));
    const material = new MeshPhysicalMaterial({
      ior: part.glass ? IOR_GLASS : IOR_PAINT,
      specularIntensity: part.glass || normalMap ? 1 : 0,
      map,
      color: map ? 0xffffff : part.glass ? CABIN : 0x888888,
      roughness: part.glass ? GLASS_ROUGHNESS : normalMap ? 1 : 0.6,
      metalness: !part.glass && normalMap && part.normalMetalness ? 1 : 0,
      side: part.doubleSided ? DoubleSide : FrontSide,
      alphaTest: part.glass ? 0 : 0.5,
    });
    const patches: ShaderPatch[] = [SPOT_COORDS_PER_PIXEL, HALL_LIGHT];
    if (part.glass && map) patches.push(GLASS_TINT);
    if (normalMap && !part.glass) {
      material.normalMap = normalMap;
      material.roughnessMap = normalMap;
      if (lacquer) {
        material.clearcoat = 1;
        material.clearcoatRoughness = LACQUER_ROUGHNESS;
      }
      if (part.normalMetalness) material.metalnessMap = normalMap;
      patches.push(XPLANE_NORMAL_PACKING);
      material.userData[XPLANE_PACKING] = {
        metalness: part.normalMetalness,
        lacquer,
      } satisfies XPlanePacking;
    }
    if (roomReflections) patches.push(ROOM_REFLECTIONS);
    patchShader(material, patches);
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    object.add(mesh);
    disposables.push(geometry, material);
  }

  for (const pending of cache.values()) {
    const decoded = await pending;
    if (decoded) disposables.push(decoded);
  }
  return { object, dispose: () => disposables.forEach((d) => d.dispose()) };
}
