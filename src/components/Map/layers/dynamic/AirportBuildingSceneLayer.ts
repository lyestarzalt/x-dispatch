/**
 * The open airport's buildings as X-Plane builds them: terminal walls and roofs, hangars and
 * towers with their textures, drawn by three.js inside the map's own WebGL context so they
 * share its depth with the terrain and stand under labels and traffic.
 *
 * The model is in metres about the airport (x east, y up, z south); each frame the map's
 * projection is joined to the transform that puts that origin on the map.
 *
 * X-Plane levels the ground under an airport and the map's terrain does not, so the model is
 * not drawn on a level plane: every corner of it is lifted by the terrain's height where it
 * stands, read into a grid the shaders look up. A wall stays upright and its foot stays on the
 * ground the map draws, on a hillside as on a plain.
 */
import * as maplibregl from 'maplibre-gl';
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CanvasTexture,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  FloatType,
  FrontSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  Points,
  PointsMaterial,
  RedFormat,
  Scene,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { decodeTexture } from '@/components/dialogs/LaunchDialog/components/aircraft3d/buildAircraft';
import {
  type GroundExtent,
  type GroundGrid,
  extendExtent,
  planGroundGrid,
  readGround,
} from '@/lib/airportBuildings/groundGrid';
import { LAMP_NUMBERS, lightPool } from '@/lib/airportBuildings/lightPools';
import type { AirportScene, ScenePiece } from '@/lib/airportBuildings/loadAirportScene';
import { sceneLight } from '@/lib/airportBuildings/sceneLight';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Meters, Milliseconds } from '@/types/units';
import { isMapRemoved, overlayLayerBeforeId } from '../types';

const LAYER_ID = 'airport-building-scene';
export const AIRPORT_BUILDING_SCENE_LAYER_IDS = [LAYER_ID];

/** Below this the airport is a dot and the scene is not drawn. */
const MIN_ZOOM = 12;
/** The first airport layers that must stay readable above a building, when on the map. */
const DRAWN_ABOVE = ['airport-gates', 'airport-gate-labels', 'airport-windsocks'];
/** Sharpens textures seen at the grazing angles a tilted map gives. */
const ANISOTROPY = 8;
/** The long side a PNG texture is decoded to: what the scene's DDS textures are cut down to. */
const MAP_TEXTURE_PX = 1024;
/** How bright a night texture's white is against the dim light the walls stand in after dark. */
const LIT_WINDOW_GAIN = 1.6;
/** How strongly a pool of lamp light adds to the ground under it; pools that overlap add up. */
const POOL_STRENGTH = 0.1;
/** Pools lie just clear of the ground, so the two are never at one depth. */
const POOL_HEIGHT_M = 0.15;
/** A pool's square, corner by corner, counter-clockwise seen from above (x east, z south). */
const POOL_CORNERS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
] as const;
/** A lamp's glow on screen, in CSS pixels across. */
const LAMP_GLOW_PX = 9;

/** The terrain is read again at most this often while its tiles are still coming in. */
const GROUND_READ_EVERY_MS: Milliseconds = 200;

/** The ground under the scene: its heights above the ground at the origin, as the shaders read them. */
interface Ground {
  grid: GroundGrid;
  heights: Float32Array;
  texture: DataTexture;
  /** The terrain's height at the scene's origin, which the heights are counted from. */
  baseM: Meters;
  /** Whether the terrain may have changed since the heights were read. */
  stale: boolean;
  readAtMs: Milliseconds;
}

/**
 * Lifts each corner by the ground under it. The grid is read point by point and the four
 * around a corner are mixed here, which needs no float filtering from the graphics card.
 */
const GROUND_GLSL = /* glsl */ `
uniform sampler2D uGround;
/** The grid's first point (x, z), then points per metre. */
uniform vec3 uGroundGrid;
uniform vec2 uGroundPoints;
float groundAt(vec2 xz) {
  vec2 at = clamp((xz - uGroundGrid.xy) * uGroundGrid.z, vec2(0.0), uGroundPoints - 1.0);
  vec2 cell = min(floor(at), uGroundPoints - 2.0);
  vec2 f = at - cell;
  ivec2 i = ivec2(cell);
  float a = texelFetch(uGround, i, 0).r;
  float b = texelFetch(uGround, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uGround, i + ivec2(0, 1), 0).r;
  float d = texelFetch(uGround, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;
/** An object placed many times is turned about the vertical only, so its own up is the scene's. */
const GROUND_LIFT_GLSL = /* glsl */ `
#ifdef USE_INSTANCING
  transformed.y += groundAt((instanceMatrix * vec4(transformed, 1.0)).xz);
#else
  transformed.y += groundAt(transformed.xz);
#endif
#include <project_vertex>
`;

type GroundUniforms = Record<'uGround' | 'uGroundGrid' | 'uGroundPoints', { value: unknown }>;

/** Makes a material stand its surface on the ground. Every material of the scene goes through here. */
function onGround<T extends MeshBasicMaterial | MeshLambertMaterial | PointsMaterial>(
  material: T,
  uniforms: GroundUniforms
): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GROUND_GLSL}`)
      .replace('#include <project_vertex>', GROUND_LIFT_GLSL);
  };
  return material;
}

/** What the layer holds on the GPU, to let go of when it leaves the map. */
interface Drawn {
  icao: string;
  renderer: WebGLRenderer | null;
  scene: Scene;
  camera: Camera;
  textures: Texture[];
  origin: AirportScene['origin'];
  ambient: AmbientLight;
  sun: DirectionalLight;
  /** The materials that have a night texture. */
  lit: MeshLambertMaterial[];
  /** The lamps' glows; null for an airport without lamps. */
  lamps: Points | null;
  /** The light the lamps lay on the ground; null when none throws any. */
  pools: Mesh | null;
  ground: Ground;
}

/** What `buildScene` makes: everything of `Drawn` the map layer does not add itself. */
type Built = Omit<Drawn, 'icao' | 'renderer' | 'camera'>;

/** A lamp's glow: a soft round dot, white at its middle. */
const GLOW_FADE: readonly [number, number][] = [
  [0, 1],
  [0.25, 0.55],
  [1, 0],
];
/**
 * A pool of light on the ground: no bright middle and a long faint edge, so the pools of one
 * mast's lamps, which lie on top of each other, read as lit concrete and not as a white disc.
 */
const POOL_FADE: readonly [number, number][] = [
  [0, 0.6],
  [0.35, 0.34],
  [0.7, 0.09],
  [1, 0],
];

/** A round dot that fades from its middle out, by `[distance, opacity]` steps. */
function fadeTexture(steps: readonly [number, number][]): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const fade = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, opacity] of steps) fade.addColorStop(at, `rgba(255,255,255,${opacity})`);
    context.fillStyle = fade;
    context.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

/** Sets the scene's light for a moment: the sun by day, lit windows and lamps after dark. */
function applyLight(held: Built, timeMs: number): void {
  const light = sceneLight(timeMs, held.origin.latitude, held.origin.longitude);
  held.ambient.intensity = light.ambientIntensity;
  held.ambient.color.set(light.ambientColor);
  held.sun.intensity = light.sunIntensity;
  held.sun.position.set(...light.sunDirection);
  for (const material of held.lit) material.emissiveIntensity = light.night * LIT_WINDOW_GAIN;
  if (held.lamps) {
    held.lamps.visible = light.night > 0;
    (held.lamps.material as PointsMaterial).opacity = light.night;
  }
  if (held.pools) {
    held.pools.visible = light.night > 0;
    (held.pools.material as MeshBasicMaterial).opacity = light.night * POOL_STRENGTH;
  }
}

let drawn: Drawn | null = null;
/** Counts the draws asked for, so one that finished building late knows it was overtaken. */
let asked = 0;

function free(held: Drawn): void {
  held.scene.traverse((node) => {
    if (node instanceof Mesh || node instanceof Points) {
      (node.geometry as BufferGeometry).dispose();
      (node.material as MeshBasicMaterial | MeshLambertMaterial | PointsMaterial).dispose();
    }
  });
  for (const texture of held.textures) texture.dispose();
  held.renderer?.dispose();
}

async function buildScene(airport: AirportScene, timeMs: number): Promise<Built> {
  const scene = new Scene();
  const ambient = new AmbientLight();
  const sun = new DirectionalLight();
  scene.add(ambient, sun);
  const lit: MeshLambertMaterial[] = [];

  let extent: GroundExtent | null = null;
  for (const piece of airport.walls) extent = extendExtent(extent, piece.positions, 3);
  for (const object of airport.objects) extent = extendExtent(extent, object.places, 4);
  const grid = planGroundGrid(extent);
  const heights = new Float32Array(grid.columns * grid.rows);
  const groundTexture = new DataTexture(heights, grid.columns, grid.rows, RedFormat, FloatType);
  groundTexture.minFilter = groundTexture.magFilter = NearestFilter;
  groundTexture.needsUpdate = true;
  const groundUniforms: GroundUniforms = {
    uGround: { value: groundTexture },
    uGroundGrid: { value: new Vector3(grid.x0, grid.z0, 1 / grid.cellM) },
    uGroundPoints: { value: new Vector2(grid.columns, grid.rows) },
  };

  const decoded = new Map<string, Texture | null>();
  const textures: Texture[] = [];
  const textureOf = async (key: string | null): Promise<Texture | null> => {
    if (!key) return null;
    if (!decoded.has(key)) {
      const source = airport.textures[key];
      const texture = source
        ? await decodeTexture(source, true, ANISOTROPY, false, MAP_TEXTURE_PX)
        : null;
      decoded.set(key, texture);
      if (texture) textures.push(texture);
    }
    return decoded.get(key) ?? null;
  };
  const surface = async (piece: ScenePiece): Promise<[BufferGeometry, MeshLambertMaterial]> => {
    const map = await textureOf(piece.texture);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(piece.positions, 3));
    // Normals come as signed bytes, read as -1 to 1.
    geometry.setAttribute('normal', new BufferAttribute(piece.normals, 3, true));
    geometry.setAttribute('uv', new BufferAttribute(piece.uvs, 2));
    geometry.setIndex(new BufferAttribute(piece.indices, 1));
    const material = onGround(
      new MeshLambertMaterial({
        map,
        color: map ? 0xffffff : 0x9aa1ab,
        side: piece.doubleSided ? DoubleSide : FrontSide,
        // A blended surface (glass, a fence's mesh) is cut where it is nearly clear: sorting
        // thousands of panes against the map's own layers is not worth what it would show.
        alphaTest: piece.cutoff ?? 0.25,
      }),
      groundUniforms
    );
    // The night texture is what the surface gives off by itself: windows with the lights on.
    const night = await textureOf(piece.lit);
    if (night) {
      material.emissiveMap = night;
      material.emissive = new Color(0xffffff);
      material.emissiveIntensity = 0;
      lit.push(material);
    }
    return [geometry, material];
  };

  for (const piece of airport.walls) {
    const mesh = new Mesh(...(await surface(piece)));
    // The whole airport is one object as far as the camera is concerned.
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  // A lamp mast or a jet bridge is one model drawn at each of its places.
  const place = new Matrix4();
  const lampAt: number[] = [];
  const lampColour: number[] = [];
  const beam = new Vector3();
  const poolAt: number[] = [];
  const poolUv: number[] = [];
  const poolColour: number[] = [];
  const poolIndex: number[] = [];
  const lamp = new Vector3();
  for (const object of airport.objects) {
    const count = object.places.length / 4;
    for (let i = 0; i < count && object.lamps.length > 0; i++) {
      place.makeRotationY(-toRadians(object.places[4 * i + 3] ?? 0));
      place.setPosition(
        object.places[4 * i] ?? 0,
        object.places[4 * i + 1] ?? 0,
        object.places[4 * i + 2] ?? 0
      );
      for (let k = 0; k + LAMP_NUMBERS <= object.lamps.length; k += LAMP_NUMBERS) {
        const value = (i: number): number => object.lamps[k + i] ?? 0;
        lamp.set(value(0), value(1), value(2)).applyMatrix4(place);
        lampAt.push(lamp.x, lamp.y, lamp.z);
        lampColour.push(value(3), value(4), value(5));
        // The light it throws, where its beam meets the ground.
        beam.set(value(6), value(7), value(8));
        if (beam.lengthSq() === 0) continue;
        beam.transformDirection(place);
        const pool = lightPool(lamp.y, [beam.x, beam.y, beam.z], value(9));
        if (!pool) continue;
        const x = lamp.x + pool.east;
        const z = lamp.z + pool.south;
        const first = poolAt.length / 3;
        for (const [across, down] of POOL_CORNERS) {
          poolAt.push(x + across * pool.radius, POOL_HEIGHT_M, z + down * pool.radius);
          poolUv.push((across + 1) / 2, (down + 1) / 2);
          poolColour.push(value(3), value(4), value(5));
        }
        poolIndex.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
    for (const piece of object.pieces) {
      const mesh = new InstancedMesh(...(await surface(piece)), count);
      for (let i = 0; i < count; i++) {
        // A heading turns clockwise seen from above, the other way from a turn about y.
        place.makeRotationY(-toRadians(object.places[4 * i + 3] ?? 0));
        place.setPosition(
          object.places[4 * i] ?? 0,
          object.places[4 * i + 1] ?? 0,
          object.places[4 * i + 2] ?? 0
        );
        mesh.setMatrixAt(i, place);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
  }
  let lamps: Points | null = null;
  if (lampAt.length > 0) {
    const glow = fadeTexture(GLOW_FADE);
    textures.push(glow);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from(lampAt), 3));
    geometry.setAttribute('color', new BufferAttribute(Float32Array.from(lampColour), 3));
    lamps = new Points(
      geometry,
      onGround(
        new PointsMaterial({
          map: glow,
          // Each lamp in its own colour: white floodlights, red obstruction lights.
          vertexColors: true,
          // The same size on screen at every distance, as the map's own airfield lights.
          size: LAMP_GLOW_PX * window.devicePixelRatio,
          sizeAttenuation: false,
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
        groundUniforms
      )
    );
    lamps.frustumCulled = false;
    scene.add(lamps);
  }
  // The light the lamps throw: one soft disc on the ground for each, drawn in one go.
  let pools: Mesh | null = null;
  if (poolIndex.length > 0) {
    const glow = fadeTexture(POOL_FADE);
    textures.push(glow);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from(poolAt), 3));
    geometry.setAttribute('uv', new BufferAttribute(Float32Array.from(poolUv), 2));
    geometry.setAttribute('color', new BufferAttribute(Float32Array.from(poolColour), 3));
    geometry.setIndex(poolIndex);
    pools = new Mesh(
      geometry,
      onGround(
        new MeshBasicMaterial({
          map: glow,
          vertexColors: true,
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
        groundUniforms
      )
    );
    pools.frustumCulled = false;
    scene.add(pools);
  }
  textures.push(groundTexture);
  const ground: Ground = {
    grid,
    heights,
    texture: groundTexture,
    baseM: 0,
    stale: true,
    readAtMs: -Infinity,
  };
  const built: Built = {
    scene,
    textures,
    origin: airport.origin,
    ambient,
    sun,
    lit,
    lamps,
    pools,
    ground,
  };
  applyLight(built, timeMs);
  return built;
}

/**
 * Draws an airport's buildings, replacing whatever airport was drawn before. Resolves once
 * they are on the map; does nothing when the map has gone meanwhile.
 */
export async function showAirportBuildingScene(
  map: maplibregl.Map,
  icao: string,
  airport: AirportScene,
  timeMs: number
): Promise<void> {
  if (drawn?.icao === icao && map.getLayer(LAYER_ID)) return;
  const mine = ++asked;
  const built = await buildScene(airport, timeMs);
  if (isMapRemoved(map) || mine !== asked) {
    free({ icao, renderer: null, camera: new Camera(), ...built });
    return;
  }
  if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
  const held: Drawn = { icao, renderer: null, camera: new Camera(), ...built };
  drawn = held;
  const { latitude, longitude } = airport.origin;
  const upright = new Matrix4().makeRotationX(Math.PI / 2);
  const { ground } = held;
  // The scene's metres on the map, as `render` lays them: x east and z south of the origin.
  const sea = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], 0);
  const perMetre = sea.meterInMercatorCoordinateUnits();
  const terrainAt = (x: Meters, z: Meters): Meters =>
    map.queryTerrainElevation(
      new maplibregl.MercatorCoordinate(sea.x + x * perMetre, sea.y + z * perMetre, 0).toLngLat()
    ) ?? 0;
  /** Reads the terrain under the scene again; true when the ground moved. */
  const readTerrain = (): boolean => {
    ground.stale = false;
    ground.readAtMs = performance.now();
    const baseM = map.getTerrain() ? terrainAt(0, 0) : 0;
    // Without terrain the map is flat and so is the scene.
    const heightAt = map.getTerrain() ? terrainAt : () => 0;
    const moved = readGround(ground.grid, heightAt, baseM, ground.heights);
    if (moved) ground.texture.needsUpdate = true;
    const changed = moved || baseM !== ground.baseM;
    ground.baseM = baseM;
    return changed;
  };
  // The terrain under the airport changes as its elevation tiles come in, as the zoom swaps
  // them for finer ones and when it is switched on or off.
  const markStale = (): void => {
    ground.stale = true;
  };
  // Once the map has settled, a last reading, and one more frame if the ground moved.
  const settle = (): void => {
    if (ground.stale && readTerrain()) map.triggerRepaint();
  };

  const layer: maplibregl.CustomLayerInterface = {
    id: LAYER_ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      held.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      held.renderer.autoClear = false;
      map.on('terrain', markStale);
      map.on('sourcedata', markStale);
      map.on('zoom', markStale);
      map.on('idle', settle);
    },
    render(_gl, args) {
      const renderer = held.renderer;
      if (!renderer || map.getZoom() < MIN_ZOOM) return;
      if (ground.stale && performance.now() - ground.readAtMs >= GROUND_READ_EVERY_MS) {
        readTerrain();
      }
      const origin = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], ground.baseM);
      const scale = origin.meterInMercatorCoordinateUnits();
      const place = new Matrix4()
        .makeTranslation(origin.x, origin.y, origin.z)
        .scale(new Vector3(scale, -scale, scale))
        .multiply(upright);
      held.camera.projectionMatrix = new Matrix4()
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(place);
      renderer.resetState();
      // The map resizes its canvas itself; three only needs to know how large it is now.
      const canvas = map.getCanvas();
      renderer.setViewport(0, 0, canvas.width, canvas.height);
      renderer.render(held.scene, held.camera);
    },
    onRemove() {
      map.off('terrain', markStale);
      map.off('sourcedata', markStale);
      map.off('zoom', markStale);
      map.off('idle', settle);
      free(held);
      if (drawn === held) drawn = null;
    },
  };
  map.addLayer(layer, DRAWN_ABOVE.find((id) => map.getLayer(id)) ?? overlayLayerBeforeId(map));
  map.triggerRepaint();
}

/**
 * Takes the buildings off the map at once. Never put off until the style has settled: the
 * next airport's layer has the same id, and a removal that ran late would take that one.
 */
export function removeAirportBuildingScene(map: maplibregl.Map): void {
  asked++;
  if (map.getStyle() && map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
}

/** Lights the buildings on the map for a moment of the day; nothing to do when none are drawn. */
export function setAirportBuildingSceneTime(map: maplibregl.Map, timeMs: number): void {
  if (!drawn || !map.getLayer(LAYER_ID)) return;
  applyLight(drawn, timeMs);
  map.triggerRepaint();
}

/** The airport whose buildings are on the map now; null when none are. */
export function airportBuildingSceneShown(map: maplibregl.Map): string | null {
  return drawn && map.getLayer(LAYER_ID) ? drawn.icao : null;
}
