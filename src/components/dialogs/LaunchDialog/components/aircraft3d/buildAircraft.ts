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
  Matrix4,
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
import {
  type ControlShares,
  MOVING_CONTROLS,
  type MovingControl,
  drivenExtents,
  drivenValue,
} from '@/lib/aircraftModel/movingParts';
import { chainMatrix } from '@/lib/aircraftModel/obj8';
import type { AircraftModel, AircraftModelTexture, TextureChannel } from '@/types/aircraftModel';
import { lightFromHall } from './hallLight';
import { nightLit, nitsInScene } from './photometry';
import { aimReflectionsAtRoom } from './roomReflections';
import { spotCoordsPerPixel } from './spotCoordsPerPixel';
import {
  freeOnceUploaded,
  freePicture,
  givePicture,
  isDecodedPicture,
  pictureFreed,
} from './uploadedPicture';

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
  /**
   * One renderer draws this for as long as it lives, so each decoded picture is freed once the
   * graphics card has it (see `freeOnceUploaded`). Off for what is kept from one view to the
   * next, as the hangar is: each view has a renderer of its own to send the pictures to.
   */
  oneRenderer?: boolean;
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
  /** The controls that move something on this aircraft, in the order they are offered. */
  controls: MovingControl[];
  /** Puts every moving part where the controls, this far out, carry it. */
  pose: (shares: ControlShares) => void;
  /** Where a moving part now is from where it rests; null for a part that is not there. */
  carriedBy: (part: number) => Matrix4 | null;
  /** Whether its panes are seen through, as once a cabin is drawn behind them, or stand for it. */
  seeThroughGlass: (through: boolean) => void;
  /**
   * Shows each texture as `sourceOf` gives it (another livery's paint), on the materials as
   * they are: no rebuild. Resolves once the new pictures are on; a later call wins over one
   * still decoding.
   */
  repaint: (sourceOf: (key: string) => AircraftModelTexture | undefined) => Promise<void>;
  /** Shows every add-on part but those hidden by a dataref in `hidden` (`AircraftModelPart.hiddenBy`). */
  hide: (hidden: ReadonlySet<string>) => void;
  /**
   * Decodes again the pictures freed once the graphics card had them (`BuildOptions.oneRenderer`),
   * for a reader that takes a texture's picture from memory: a second renderer. Resolves, once
   * every texture has its picture, to what frees them again.
   */
  pictures: () => Promise<() => void>;
  /** Frees the GPU buffers and textures. */
  dispose: () => void;
}

/**
 * The width and height a PNG declares in its header (the IHDR chunk, which always comes first);
 * null for anything that does not start as a PNG does.
 */
export function pngSize(data: Uint8Array): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 24 || signature.some((byte, i) => data[i] !== byte)) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

async function decodeBitmap(data: Uint8Array, maxPx = MAX_PNG_PX): Promise<ImageBitmap> {
  const blob = new Blob([data as BlobPart], { type: 'image/png' });
  const options: ImageBitmapOptions = {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  };
  // The size is read from the file's header, so a picture too large is decoded once, straight
  // to the size it is kept at, and not once to be measured and again to be made smaller.
  const size = pngSize(data);
  const longSide = size ? Math.max(size.width, size.height) : 0;
  if (size && longSide > maxPx) {
    return createImageBitmap(blob, {
      ...options,
      resizeWidth: Math.round((size.width * maxPx) / longSide),
      resizeHeight: Math.round((size.height * maxPx) / longSide),
      resizeQuality: 'high',
    });
  }
  return createImageBitmap(blob, options);
}

async function decodePng(data: Uint8Array, oneRenderer: boolean, maxPx?: number): Promise<Texture> {
  const texture = new Texture(await decodeBitmap(data, maxPx));
  texture.flipY = false; // flipped while decoding
  // Whichever picture it holds by then: the first, or one decoded again (see `pictures`).
  texture.addEventListener('dispose', () => {
    const picture: unknown = texture.image;
    if (isDecodedPicture(picture)) picture.close();
  });
  if (oneRenderer) freeOnceUploaded(texture);
  return texture;
}

function decodeDds(data: Uint8Array): Texture | null {
  // Read where it lies: the levels are views into the file, and a file that is its buffer whole
  // (as every texture taken from the main process is) needs no second copy of itself.
  const whole = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
  const buffer = whole
    ? data.buffer
    : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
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
  anisotropy: number,
  oneRenderer = false,
  maxPngPx?: number
): Promise<Texture | null> {
  const texture =
    source.format === 'dds'
      ? decodeDds(source.data)
      : await decodePng(source.data, oneRenderer, maxPngPx);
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
type Channel = TextureChannel['channel'];
export interface XPlanePacking {
  /** The channel of the material's `roughnessMap` that holds gloss; null without one. */
  gloss: Channel | null;
  /** The channel of its `metalnessMap` that holds metalness; null without one. */
  metalness: Channel | null;
  /** Gloss shows as a coat of lacquer. */
  lacquer: boolean;
}

/**
 * X-Plane packs its maps differently from three.js: red and green of the normal map are the
 * normal's X and Y (Z is rebuilt), and gloss and metalness sit in the channels the object's
 * texture lines give them (see `Obj8Surface`), in the normal map itself or in a map of their own.
 */
const xplanePacking = (gloss: Channel | null, metalness: Channel | null): ShaderPatch => ({
  name: `xplane-packing-${gloss ?? 'none'}-${metalness ?? 'none'}`,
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
        ShaderChunk.roughnessmap_fragment.replace(
          'texelRoughness.g',
          `( 1.0 - texelRoughness.${gloss ?? 'g'} )`
        )
      )
      .replace(
        '#include <metalnessmap_fragment>',
        ShaderChunk.metalnessmap_fragment.replace(
          'texelMetalness.b',
          `texelMetalness.${metalness ?? 'b'}`
        )
      );
    if (!gloss) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      ShaderChunk.lights_physical_fragment.replace(
        'material.clearcoat = clearcoat;',
        `material.clearcoat = clearcoat * smoothstep( ${LACQUER_FROM_GLOSS[0].toFixed(2)}, ${LACQUER_FROM_GLOSS[1].toFixed(2)}, texelRoughness.${gloss} ) * ( 1.0 - metalnessFactor );`
      )
    );
  },
});

/**
 * X-Plane's night texture follows the hour where the object sets no level of its own: full
 * after dark, off by day (see `nightLit`).
 */
const NIGHT_TEXTURE_BY_HOUR: ShaderPatch = {
  name: 'night-texture-by-hour',
  apply: (shader) => {
    shader.uniforms.nightLit = nightLit;
    shader.fragmentShader = `uniform float nightLit;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= nightLit;'
    );
  },
};

const CABIN_GLSL = `vec3( ${CABIN.r.toFixed(4)}, ${CABIN.g.toFixed(4)}, ${CABIN.b.toFixed(4)} )`;
/**
 * Lays the glass texture's tint over the cabin colour by its alpha, and makes the pane opaque.
 * Once the cabin is drawn (`cabinShown` at 1) the pane is the tint alone, as thin as its alpha
 * has it, and the cabin is seen through it.
 */
function glassTint(cabinShown: { value: number }): ShaderPatch {
  return {
    name: 'xplane-glass-tint',
    apply: (shader) => {
      shader.uniforms.cabinShown = cabinShown;
      shader.fragmentShader = `uniform float cabinShown;\n${shader.fragmentShader}`.replace(
        '#include <map_fragment>',
        ShaderChunk.map_fragment.replace(
          'diffuseColor *= sampledDiffuseColor;',
          `diffuseColor = mix( vec4( mix( ${CABIN_GLSL}, sampledDiffuseColor.rgb, sampledDiffuseColor.a ), 1.0 ), sampledDiffuseColor, cabinShown );`
        )
      );
    },
  };
}

/**
 * Turns a loaded model into meshes with X-Plane's material model: reflectance 0.04 with a normal
 * map, matte without one. Glass is a dielectric pane over an undrawn cabin (see `CABIN`).
 */
export async function buildAircraft(
  model: AircraftModel,
  anisotropy: number,
  { lacquer = true, roomReflections = true, oneRenderer = false }: BuildOptions = {}
): Promise<BuiltAircraft> {
  const object = new Group();
  const disposables: { dispose: () => void }[] = [];
  // The panes that stand in for a cabin until one is drawn behind them (see `glassTint`).
  const cabinShown = { value: 0 };
  const panes: MeshPhysicalMaterial[] = [];
  // A moving part is carried from where the resting pose has it to where its chain puts it:
  // out of the aircraft's space into its object's, back to before the chain, then through it.
  const moving = model.moving ?? [];
  const extents = drivenExtents(moving.map((part) => part.chain));
  const carriers = moving.map(({ chain, rest, frame }) => {
    const group = new Group();
    group.matrixAutoUpdate = false;
    object.add(group);
    const before = new Matrix4().fromArray(frame);
    const after = new Matrix4().fromArray(rest).invert().multiply(before.clone().invert());
    return { group, chain, before, after };
  });
  // The draws of each add-on part, by the dataref that hides it.
  const switchable = new Map<string, Mesh[]>();
  const used = new Set(moving.flatMap((part) => part.controls));
  const controls = MOVING_CONTROLS.filter((control) => used.has(control));
  const cache = new Map<string, Promise<Texture | null>>();
  // Whether each key is decoded as colour, and the file it now shows.
  const colour = new Map<string, boolean>();
  const shown = new Map<string, AircraftModelTexture>();
  const texture = (key: string | null, srgb: boolean): Promise<Texture | null> => {
    const source = key ? model.textures[key] : undefined;
    if (!key || !source) return Promise.resolve(null);
    let pending = cache.get(key);
    if (!pending) {
      pending = decodeTexture(source, srgb, anisotropy, oneRenderer).catch(() => null);
      cache.set(key, pending);
      colour.set(key, srgb);
      shown.set(key, source);
    }
    return pending;
  };
  // Where each texture is drawn, so that another livery's copy can take its place.
  type MapSlot = 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap' | 'emissiveMap';
  const slots: { material: MeshPhysicalMaterial; slot: MapSlot; key: string }[] = [];
  const holds = (material: MeshPhysicalMaterial, slot: MapSlot, key: string | null | undefined) => {
    if (key && material[slot]) slots.push({ material, slot, key });
  };

  // Every picture is set decoding before any is waited for: the browser decodes them off this
  // thread, several at once, and one after another they took most of the wait for the aircraft.
  for (const part of model.parts) {
    void texture(part.texture, true);
    void texture(part.normalMap, false);
    void texture(part.gloss?.texture ?? null, false);
    void texture(part.metalness?.texture ?? null, false);
    void texture(part.lit?.texture ?? null, true);
  }

  for (const part of model.parts) {
    const [map, normalMap, glossMap, metalnessMap] = await Promise.all([
      texture(part.texture, true),
      texture(part.normalMap, false),
      texture(part.gloss?.texture ?? null, false),
      texture(part.metalness?.texture ?? null, false),
    ]);
    const gloss = !part.glass && glossMap ? (part.gloss?.channel ?? null) : null;
    const metalness = !part.glass && metalnessMap ? (part.metalness?.channel ?? null) : null;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(part.normals, 3));
    geometry.setAttribute('uv', new BufferAttribute(part.uvs, 2));
    const material = new MeshPhysicalMaterial({
      ior: part.glass ? IOR_GLASS : IOR_PAINT,
      specularIntensity: part.glass || gloss ? 1 : 0,
      map,
      color: map ? 0xffffff : part.glass ? CABIN : 0x888888,
      roughness: part.glass ? GLASS_ROUGHNESS : gloss ? 1 : 0.6,
      metalness: metalness ? 1 : 0,
      side: part.doubleSided ? DoubleSide : FrontSide,
      alphaTest: part.glass ? 0 : 0.5,
      // Draped triangles lie under whatever shares their height; `ATTR_poly_os` ones over it.
      polygonOffset: Boolean(part.layer),
      polygonOffsetFactor: -(part.layer ?? 0),
      polygonOffsetUnits: -(part.layer ?? 0),
    });
    const patches: ShaderPatch[] = [SPOT_COORDS_PER_PIXEL, HALL_LIGHT];
    if (part.glass && map) {
      patches.push(glassTint(cabinShown));
      panes.push(material);
    }
    if (!part.glass && (normalMap || gloss || metalness)) {
      material.normalMap = normalMap;
      if (gloss) material.roughnessMap = glossMap;
      if (gloss && lacquer) {
        material.clearcoat = 1;
        material.clearcoatRoughness = LACQUER_ROUGHNESS;
      }
      if (metalness) material.metalnessMap = metalnessMap;
      patches.push(xplanePacking(gloss, metalness));
      material.userData[XPLANE_PACKING] = {
        gloss,
        metalness,
        lacquer: lacquer && gloss !== null,
      } satisfies XPlanePacking;
    }
    holds(material, 'map', part.texture);
    holds(material, 'normalMap', part.normalMap);
    holds(material, 'roughnessMap', part.gloss?.texture);
    holds(material, 'metalnessMap', part.metalness?.texture);
    const litMap = await texture(part.lit?.texture ?? null, true);
    if (part.lit && litMap) {
      // What the surface gives off by itself, at the luminance the object states.
      material.emissiveMap = litMap;
      material.emissive.set(0xffffff);
      material.emissiveIntensity = nitsInScene(part.lit.nits) * (part.lit.level ?? 1);
      if (part.lit.level === null) patches.push(NIGHT_TEXTURE_BY_HOUR);
      holds(material, 'emissiveMap', part.lit.texture);
    }
    if (roomReflections) patches.push(ROOM_REFLECTIONS);
    patchShader(material, patches);
    disposables.push(geometry, material);
    const ranges = part.ranges ?? [];
    const draw = (shape: BufferGeometry, into: Group) => {
      const mesh = new Mesh(shape, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      into.add(mesh);
      if (part.hiddenBy) {
        const meshes = switchable.get(part.hiddenBy) ?? [];
        meshes.push(mesh);
        switchable.set(part.hiddenBy, meshes);
      }
    };
    // All that stays put is one draw, as it always was; each moving part is a draw of its own
    // out of the same buffers, under the group that carries the part.
    const still = ranges[0]?.start ?? Infinity;
    if (still > 0) {
      if (Number.isFinite(still)) geometry.setDrawRange(0, still);
      draw(geometry, object);
    }
    for (const { part: index, start, end } of ranges) {
      const carrier = carriers[index];
      if (!carrier) continue;
      const piece = new BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) {
        piece.setAttribute(name, attribute);
      }
      piece.setDrawRange(start, end - start);
      draw(piece, carrier.group);
      disposables.push(piece);
    }
  }

  // The pictures on the materials now, by key; each is freed once it is replaced or at the end.
  const decoded = new Map<string, Texture>();
  for (const [key, pending] of cache) {
    const picture = await pending;
    if (picture) decoded.set(key, picture);
  }
  let repaints = 0;
  const repaint = async (
    sourceOf: (key: string) => AircraftModelTexture | undefined
  ): Promise<void> => {
    const turn = ++repaints;
    const changed = [...shown.keys()].flatMap((key) => {
      const source = sourceOf(key);
      return source && source !== shown.get(key) ? [{ key, source }] : [];
    });
    const fresh = await Promise.all(
      changed.map(({ key, source }) =>
        decodeTexture(source, colour.get(key) ?? true, anisotropy, oneRenderer).catch(() => null)
      )
    );
    if (turn !== repaints) {
      fresh.forEach((picture) => picture?.dispose());
      return;
    }
    changed.forEach(({ key, source }, i) => {
      const picture = fresh[i];
      if (!picture) return;
      for (const slot of slots) {
        if (slot.key !== key) continue;
        slot.material[slot.slot] = picture;
        slot.material.needsUpdate = true;
      }
      decoded.get(key)?.dispose();
      decoded.set(key, picture);
      shown.set(key, source);
    });
  };
  const pictures = async (): Promise<() => void> => {
    const given: Texture[] = [];
    await Promise.all(
      [...decoded].map(async ([key, picture]) => {
        const source = shown.get(key);
        if (source?.format !== 'png' || !pictureFreed(picture)) return;
        const bitmap = await decodeBitmap(source.data).catch(() => null);
        if (!bitmap) return;
        // Freed and decoded by another call meanwhile, or replaced by another livery's.
        if (!pictureFreed(picture) || decoded.get(key) !== picture) {
          bitmap.close();
          return;
        }
        givePicture(picture, bitmap);
        given.push(picture);
      })
    );
    return () => given.forEach(freePicture);
  };
  const pose = (shares: ControlShares): void => {
    const valueOf = (dataref: string) => drivenValue(dataref, extents, shares);
    for (const { group, chain, before, after } of carriers) {
      group.matrix.copy(before).multiply(chainMatrix(chain, valueOf)).multiply(after);
      group.matrixWorldNeedsUpdate = true;
    }
  };
  const carriedBy = (part: number): Matrix4 | null => carriers[part]?.group.matrix ?? null;
  return {
    object,
    controls,
    pose,
    carriedBy,
    seeThroughGlass: (through) => {
      cabinShown.value = through ? 1 : 0;
      for (const pane of panes) {
        if (pane.transparent === through) continue;
        pane.transparent = through;
        pane.depthWrite = !through;
        pane.needsUpdate = true;
      }
    },
    repaint,
    pictures,
    hide: (hidden) => {
      for (const [dataref, meshes] of switchable) {
        for (const mesh of meshes) mesh.visible = !hidden.has(dataref);
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      decoded.forEach((picture) => picture.dispose());
    },
  };
}
