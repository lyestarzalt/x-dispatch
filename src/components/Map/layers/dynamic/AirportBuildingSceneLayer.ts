/**
 * The open airport's buildings as X-Plane builds them: terminal walls and roofs, hangars and
 * towers with their textures, drawn by three.js inside the map's own WebGL context so they
 * share its depth with the terrain and stand under labels and traffic.
 *
 * The model is in metres about the airport (x east, y up, z south); each frame the map's
 * projection is joined to the transform that puts that origin on the map.
 *
 * X-Plane levels the ground under an airport and the map's terrain does not, so the model is
 * not drawn on one level plane. Each building stands whole at the terrain's height under its
 * middle, so its roof is level and its walls keep their shape, and the lowest metres of its
 * walls reach down or up to the ground the map draws where they stand. The terrain's heights
 * are read into a grid the shaders look up.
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
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  NearestFilter,
  Points,
  PointsMaterial,
  RGBADepthPacking,
  RedFormat,
  Scene,
  type Texture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';
import { decodeTexture } from '@/components/dialogs/LaunchDialog/components/aircraft3d/buildAircraft';
import {
  DETAIL_REACH,
  type ScenePoint,
  cameraDistancePx,
  cameraInScene,
  detailShown,
  nearestPlaceM,
} from '@/lib/airportBuildings/detailReach';
import { windsockLiftIndex, windsockSwing } from '@/lib/airportBuildings/fieldObjects';
import {
  type GroundExtent,
  type GroundGrid,
  extendExtent,
  planGroundGrid,
  readGround,
} from '@/lib/airportBuildings/groundGrid';
import { LAMP_NUMBERS, lightPool } from '@/lib/airportBuildings/lightPools';
import type {
  AirportScene,
  SceneObject,
  ScenePiece,
} from '@/lib/airportBuildings/loadAirportScene';
import { nearestWithinBudget } from '@/lib/airportBuildings/parkedBudget';
import { COVER_SCALE, type DepthPicture, coveredPoints } from '@/lib/airportBuildings/sceneCover';
import { sceneLight } from '@/lib/airportBuildings/sceneLight';
import { isMapSeen } from '@/lib/map/mapSeen';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Degrees, Knots, Meters, Milliseconds, TrueDegrees } from '@/types/units';
import { metersPerPixel } from '../labelSize';
import { isMapRemoved, overlayLayerBeforeId } from '../types';

const LAYER_ID = 'airport-building-scene';
export const AIRPORT_BUILDING_SCENE_LAYER_IDS = [LAYER_ID];

/** Below this the airport is a dot and the scene is not drawn. */
const MIN_ZOOM = 12;
/** The first airport layers that must stay readable above a building, when on the map. */
const DRAWN_ABOVE = ['airport-gates', 'airport-gate-labels', 'airport-windsocks'];
/**
 * How far a surface that lies on another is pulled towards the camera, in steps of the depth
 * buffer and by its slope to the view; negative is nearer.
 */
const RAISED_DEPTH_STEPS = -16;
const RAISED_DEPTH_SLOPE = -2;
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
  /** What every material of the scene reads the ground from. */
  uniforms: GroundUniforms;
}

/** The foot of a building: the height over which its walls give way to meet the ground. */
const FOOT_M: Meters = 3;

/** Deeper than this under its building's ground, a surface is not drawn. */
const UNDERGROUND_M: Meters = 0.05;

/**
 * The ground at a place. The grid is read point by point and the four around a place are
 * mixed here, which needs no float filtering from the graphics card.
 */
const GROUND_GLSL = /* glsl */ `
uniform sampler2D uGround;
/** The grid's first point (x, z), then points per metre. */
uniform vec3 uGroundGrid;
uniform vec2 uGroundPoints;
/** The x and z whose ground the corner's building stands at. */
attribute vec2 groundAnchor;
/** The corner's height over the ground its building stands on; negative is under it. */
varying float vGroundUp;
/** Where the camera is in the scene's metres, and how far the corner is from it. */
uniform vec3 uAirEye;
varying float vAirAway;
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
/**
 * Above its foot a corner keeps its height over the building's own ground, so nothing bends.
 * Through the foot it runs from there to the ground where it stands, and below that it keeps
 * its depth under that ground. An object placed many times is turned about the vertical
 * only, so its own up is the scene's.
 */
const GROUND_LIFT_GLSL = /* glsl */ `
vec4 groundPlace = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  groundPlace = instanceMatrix * groundPlace;
#endif
vGroundUp = groundPlace.y;
float groundHere = groundAt(groundPlace.xz);
float groundHome = groundAt(groundAnchor);
float groundFoot = ${FOOT_M.toFixed(1)};
float groundLift = groundPlace.y >= groundFoot
  ? groundHome
  : groundPlace.y <= 0.0
    ? groundHere
    : mix(groundHere, groundHome, groundPlace.y / groundFoot);
transformed.y += groundLift;
vAirAway = distance(vec3(groundPlace.x, groundPlace.y + groundLift, groundPlace.z), uAirEye);
#include <project_vertex>
`;
/**
 * The air between the camera and a surface (the view from the tower): haze takes the surface
 * towards its own colour with distance, and a light, which only adds, is dimmed.
 */
const AIR_GLSL = /* glsl */ `
varying float vAirAway;
uniform float uAirPerMetre;
uniform vec3 uAirColour;
`;
const airFragment = (glows: boolean): string => /* glsl */ `
float airKept = exp(-uAirPerMetre * vAirAway);
gl_FragColor.rgb = ${glows ? 'gl_FragColor.rgb * airKept' : 'mix(uAirColour, gl_FragColor.rgb, airKept)'};
`;
/** The air every material of every scene reads: none until the tower view sets some. */
const AIR = {
  uAirEye: { value: new Vector3() },
  uAirPerMetre: { value: 0 },
  uAirColour: { value: new Vector3(1, 1, 1) },
};

type GroundUniforms = Record<'uGround' | 'uGroundGrid' | 'uGroundPoints', { value: unknown }>;

/** Makes a material stand its surface on the ground. Every material of the scene goes through here. */
function onGround<
  T extends MeshBasicMaterial | MeshDepthMaterial | MeshLambertMaterial | PointsMaterial,
>(material: T, uniforms: GroundUniforms, glows = false): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, AIR);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GROUND_GLSL}`)
      .replace('#include <project_vertex>', GROUND_LIFT_GLSL);
    // The map's ground is flat paint that hides nothing, so what a model keeps under the
    // ground (a tower's shaft, a foundation) is not drawn, as X-Plane's ground hides it.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vGroundUp;\n${AIR_GLSL}`)
      // Three's own fog measures from a camera the map's matrix does not give it.
      .replace('#include <fog_fragment>', airFragment(glows))
      .replace(
        '#include <clipping_planes_fragment>',
        `if (vGroundUp < ${(-UNDERGROUND_M).toFixed(2)}) discard;\n#include <clipping_planes_fragment>`
      );
  };
  return material;
}

/** The parts an object adds up close: drawn while the camera is near one of its places. */
interface Detail {
  /** Where the object stands, as `SceneObject.places`. */
  places: Float32Array;
  /** How near X-Plane draws them from. */
  withinM: Meters;
  meshes: Mesh[];
}

/** What is parked (carts, cars): one model, drawn at the places near the camera only. */
interface Parked {
  object: SceneObject;
  meshes: InstancedMesh[];
  /** The ground anchors of the places drawn, in the order they are drawn. */
  anchors: InstancedBufferAttribute;
  /** Triangles in one of it. */
  trianglesEach: number;
}

/**
 * The most triangles of parked things drawn at once, the nearest first. A hub's aprons hold
 * seven million; this many is a tenth of what its terminals take.
 */
const PARKED_TRIANGLE_BUDGET = 250_000;
/** Which parked things are near is worked out again once the camera has moved this far. */
const PARKED_LOOK_AGAIN_M: Meters = 40;

/** The windsocks at one lift of the sock: of all the lifts, the one the wind asks for is shown. */
interface Sock {
  lift: number;
  places: Float32Array;
  meshes: InstancedMesh[];
}

/** The wind the windsocks show; null hangs them down the pole. */
let wind: { from: TrueDegrees; speedKt: Knots } | null = null;
/** A windsock moves while the camera is this near one, in X-Plane's own terms. */
const SOCK_MOVES_WITHIN_M: Meters = 500;
/** How often a moving windsock is drawn again. */
const SOCK_FRAME_MS: Milliseconds = 66;

/** A point on the ground the buildings may hide: a stand marker. */
export interface CoverPoint {
  id: number;
  latitude: Degrees;
  longitude: Degrees;
}

/** The points asked about and who is told which are hidden; null while nobody asks. */
let cover: { points: readonly CoverPoint[]; tell: (covered: number[]) => void } | null = null;
/** While set nobody needs the answer (the stand markers are hidden) and the scene is not drawn twice. */
let coverPaused = false;
/** The camera does not move far in this time: the points are looked up no more often. */
const COVER_EVERY_MS: Milliseconds = 150;

/** The scene drawn once more as depths, to tell which points it hides. */
interface CoverPass {
  target: WebGLRenderTarget;
  material: MeshDepthMaterial;
  picture: DepthPicture;
  /** What the last look was taken for: the camera, the ground and the points. */
  key: string;
  atMs: number;
  /** The view changed since the last look, which is still to be taken. */
  pending: boolean;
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
  details: Detail[];
  parked: Parked[];
  /** Where the camera was when the parked things near it were last picked; null before. */
  parkedEye: ScenePoint | null;
  socks: Sock[];
  /** The wind and lift the windsocks were last set for. */
  sockKey: string;
  /** Null until a point is first asked about. */
  coverPass: CoverPass | null;
  /** Stops listening to the map; null while the layer is not on it. */
  unwatch: (() => void) | null;
  /** What the scene was built from, and the map layer that draws it, to put it back as it is. */
  source: AirportScene | null;
  layer: maplibregl.CustomLayerInterface | null;
}

/** What `buildScene` makes: everything of `Drawn` the map layer does not add itself. */
type Built = Omit<
  Drawn,
  'icao' | 'renderer' | 'camera' | 'unwatch' | 'coverPass' | 'source' | 'layer'
>;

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

/** The layer the buildings go under: the first that must stay readable above them. */
function sceneBeforeId(map: maplibregl.Map): string | undefined {
  return DRAWN_ABOVE.find((id) => map.getLayer(id)) ?? overlayLayerBeforeId(map);
}

function free(held: Drawn): void {
  held.source = null;
  held.layer = null;
  held.unwatch?.();
  held.unwatch = null;
  held.scene.traverse((node) => {
    if (node instanceof Mesh || node instanceof Points) {
      (node.geometry as BufferGeometry).dispose();
      (node.material as MeshBasicMaterial | MeshLambertMaterial | PointsMaterial).dispose();
    }
  });
  for (const texture of held.textures) texture.dispose();
  held.coverPass?.target.dispose();
  held.coverPass?.material.dispose();
  held.coverPass = null;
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
  const surface = async (
    piece: ScenePiece,
    anchors: BufferAttribute
  ): Promise<[BufferGeometry, MeshLambertMaterial]> => {
    const map = await textureOf(piece.texture);
    // A scene built by a main process from before these were added has none.
    const raised = piece.raised === true;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(piece.positions, 3));
    // Normals come as signed bytes, read as -1 to 1.
    geometry.setAttribute('normal', new BufferAttribute(piece.normals, 3, true));
    geometry.setAttribute('uv', new BufferAttribute(piece.uvs, 2));
    geometry.setAttribute('groundAnchor', anchors);
    geometry.setIndex(new BufferAttribute(piece.indices, 1));
    const material = onGround(
      new MeshLambertMaterial({
        map,
        color: map ? 0xffffff : 0x9aa1ab,
        side: piece.doubleSided ? DoubleSide : FrontSide,
        // A blended surface (glass, a fence's mesh) is cut where it is nearly clear: sorting
        // thousands of panes against the map's own layers is not worth what it would show.
        alphaTest: piece.cutoff ?? 0.25,
        // A panel that lies on a wall is drawn a few depth steps nearer, so it wins at every
        // distance instead of flickering with the wall where the map's depth cannot part them.
        polygonOffset: raised,
        polygonOffsetFactor: RAISED_DEPTH_SLOPE,
        polygonOffsetUnits: RAISED_DEPTH_STEPS,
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

  const details: Detail[] = [];
  for (const piece of airport.walls) {
    // A wall read before its corners named their building follows the ground corner by corner.
    const anchors =
      piece.anchors ??
      Float32Array.from({ length: (piece.positions.length / 3) * 2 }, (_, i) =>
        i % 2 === 0
          ? (piece.positions[(i / 2) * 3] ?? 0)
          : (piece.positions[((i - 1) / 2) * 3 + 2] ?? 0)
      );
    const mesh = new Mesh(...(await surface(piece, new BufferAttribute(anchors, 2))));
    // The whole airport is one object as far as the camera is concerned.
    mesh.frustumCulled = false;
    scene.add(mesh);
    if (piece.around && piece.withinM !== null) {
      // A square of heavy fence, out of the picture until the camera comes near it.
      mesh.visible = false;
      details.push({
        places: Float32Array.of(piece.around[0], 0, piece.around[1], 0),
        withinM: piece.withinM,
        meshes: [mesh],
      });
    }
  }
  // A lamp mast or a jet bridge is one model drawn at each of its places.
  const place = new Matrix4();
  const parked: Parked[] = [];
  const socks: Sock[] = [];
  const lampAt: number[] = [];
  const lampAnchor: number[] = [];
  const lampColour: number[] = [];
  const beam = new Vector3();
  const poolAt: number[] = [];
  const poolAnchor: number[] = [];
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
        lampAnchor.push(object.anchors[2 * i] ?? lamp.x, object.anchors[2 * i + 1] ?? lamp.z);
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
          // A pool lies on the ground, each corner where the ground is under it.
          poolAnchor.push(x + across * pool.radius, z + down * pool.radius);
          poolUv.push((across + 1) / 2, (down + 1) / 2);
          poolColour.push(value(3), value(4), value(5));
        }
        poolIndex.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
    // What is parked draws a changing choice of its places, so its anchors are its own copy.
    const anchors = new InstancedBufferAttribute(
      object.nearM == null ? object.anchors : object.anchors.slice(),
      2
    );
    const near = new Map<Meters, Detail>();
    const meshes: InstancedMesh[] = [];
    for (const piece of object.pieces) {
      const mesh = new InstancedMesh(...(await surface(piece, anchors)), count);
      meshes.push(mesh);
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
      if (piece.withinM === null) continue;
      // Detail for up close stays out of the picture until the camera comes near.
      mesh.visible = false;
      let detail = near.get(piece.withinM);
      if (!detail) {
        detail = { places: object.places, withinM: piece.withinM, meshes: [] };
        near.set(piece.withinM, detail);
        details.push(detail);
      }
      detail.meshes.push(mesh);
    }
    if (object.nearM != null) {
      for (const mesh of meshes) mesh.count = 0;
      parked.push({
        object,
        meshes,
        anchors,
        trianglesEach: object.pieces.reduce((sum, piece) => sum + piece.indices.length / 3, 0),
      });
    } else if (object.sockLift != null) {
      for (const mesh of meshes) mesh.visible = object.sockLift === 0;
      socks.push({ lift: object.sockLift, places: object.places, meshes });
    }
  }
  let lamps: Points | null = null;
  if (lampAt.length > 0) {
    const glow = fadeTexture(GLOW_FADE);
    textures.push(glow);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from(lampAt), 3));
    geometry.setAttribute('color', new BufferAttribute(Float32Array.from(lampColour), 3));
    geometry.setAttribute('groundAnchor', new BufferAttribute(Float32Array.from(lampAnchor), 2));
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
        groundUniforms,
        true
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
    geometry.setAttribute('groundAnchor', new BufferAttribute(Float32Array.from(poolAnchor), 2));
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
        groundUniforms,
        true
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
    uniforms: groundUniforms,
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
    details,
    parked,
    parkedEye: null,
    socks,
    sockKey: '',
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
  // A basemap change can drop the layer without telling it. The scene is still whole, so it
  // goes back as it is: building it again took seconds, with no buildings meanwhile.
  if (drawn?.source === airport && drawn.layer) {
    asked++;
    drawn.unwatch?.();
    drawn.unwatch = null;
    map.addLayer(drawn.layer, sceneBeforeId(map));
    map.triggerRepaint();
    return;
  }
  const mine = ++asked;
  const built = await buildScene(airport, timeMs);
  if (isMapRemoved(map) || mine !== asked) {
    free({
      icao,
      renderer: null,
      camera: new Camera(),
      unwatch: null,
      coverPass: null,
      source: null,
      layer: null,
      ...built,
    });
    return;
  }
  if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
  // A basemap change drops the layer without telling it: what it held is let go of here.
  if (drawn) {
    free(drawn);
    drawn = null;
  }
  const held: Drawn = {
    icao,
    renderer: null,
    camera: new Camera(),
    unwatch: null,
    coverPass: null,
    source: airport,
    layer: null,
    ...built,
  };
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
    // The last look at what the buildings hide, put off while the camera moved.
    else if (cover && held.coverPass?.pending) map.triggerRepaint();
  };
  /** Where the map's camera is in the scene's metres. */
  const eyeNow = (): ScenePoint => {
    const centre = map.getCenter();
    const at = maplibregl.MercatorCoordinate.fromLngLat(centre, 0);
    return cameraInScene(
      { x: (at.x - sea.x) / perMetre, z: (at.y - sea.y) / perMetre },
      cameraDistancePx(map.getContainer().clientHeight, map.getVerticalFieldOfView()) *
        metersPerPixel(centre.lat, map.getZoom()),
      map.getBearing(),
      map.getPitch()
    );
  };
  /** Shows the parts objects add up close for where the camera is. */
  const showDetails = (eye: ScenePoint): void => {
    for (const detail of held.details) {
      const shown = detailShown(detail.withinM, nearestPlaceM(detail.places, eye));
      for (const mesh of detail.meshes) mesh.visible = shown;
    }
  };
  const turned = new Matrix4();
  /** Picks the parked things nearest the camera, as many as the budget draws. */
  const showParked = (eye: ScenePoint): void => {
    const last = held.parkedEye;
    if (last && Math.hypot(eye.x - last.x, eye.y - last.y, eye.z - last.z) < PARKED_LOOK_AGAIN_M) {
      return;
    }
    held.parkedEye = eye;
    const chosen = nearestWithinBudget(
      held.parked.map((item) => ({
        places: item.object.places,
        trianglesEach: item.trianglesEach,
        reachM: (item.object.nearM ?? 0) * DETAIL_REACH,
      })),
      eye,
      PARKED_TRIANGLE_BUDGET
    );
    held.parked.forEach((item, at) => {
      const { places, anchors } = item.object;
      const picked = chosen[at] ?? [];
      picked.forEach((from, to) => {
        turned.makeRotationY(-toRadians(places[4 * from + 3] ?? 0));
        turned.setPosition(
          places[4 * from] ?? 0,
          places[4 * from + 1] ?? 0,
          places[4 * from + 2] ?? 0
        );
        for (const mesh of item.meshes) mesh.setMatrixAt(to, turned);
        item.anchors.setXY(to, anchors[2 * from] ?? 0, anchors[2 * from + 1] ?? 0);
      });
      item.anchors.needsUpdate = true;
      for (const mesh of item.meshes) {
        mesh.count = picked.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  };
  let sockTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Turns the windsocks into the wind and lifts them by its speed. Near the camera they move
   * as X-Plane's do, a frame at a time; from further off they hold still.
   */
  const showSocks = (eye: ScenePoint): void => {
    const speedKt = wind?.speedKt ?? 0;
    const first = held.socks[0];
    const moving =
      speedKt >= 1 &&
      first !== undefined &&
      detailShown(SOCK_MOVES_WITHIN_M, nearestPlaceM(first.places, eye));
    const timeS = moving ? performance.now() / 1000 : 0;
    const lift = windsockLiftIndex(speedKt, timeS);
    const heading = (wind?.from ?? 0) + windsockSwing(speedKt, timeS);
    const key = `${lift}|${heading.toFixed(1)}`;
    if (key !== held.sockKey) {
      held.sockKey = key;
      for (const sock of held.socks) {
        const shown = sock.lift === lift;
        for (const mesh of sock.meshes) mesh.visible = shown;
        if (!shown) continue;
        for (let i = 0; 4 * i < sock.places.length; i++) {
          turned.makeRotationY(-toRadians(heading));
          turned.setPosition(
            sock.places[4 * i] ?? 0,
            sock.places[4 * i + 1] ?? 0,
            sock.places[4 * i + 2] ?? 0
          );
          for (const mesh of sock.meshes) mesh.setMatrixAt(i, turned);
        }
        for (const mesh of sock.meshes) mesh.instanceMatrix.needsUpdate = true;
      }
    }
    // The next frame of a moving sock, while somebody sees the map.
    if (moving && sockTimer === null && isMapSeen()) {
      sockTimer = setTimeout(() => {
        sockTimer = null;
        if (drawn === held && !isMapRemoved(map) && map.getLayer(LAYER_ID)) map.triggerRepaint();
      }, SOCK_FRAME_MS);
    }
  };
  /** The matrix that takes the scene's metres to the screen, from what the map hands a layer. */
  const sceneMatrix = (mainMatrix: ArrayLike<number>): Matrix4 => {
    const origin = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], ground.baseM);
    const scale = origin.meterInMercatorCoordinateUnits();
    return new Matrix4().fromArray(mainMatrix).multiply(
      new Matrix4()
        .makeTranslation(origin.x, origin.y, origin.z)
        .scale(new Vector3(scale, -scale, scale))
        .multiply(upright)
    );
  };
  /**
   * Draws the scene as depths into a small picture and tells which of the asked points a
   * building hides. Run before the map draws, when the view has changed.
   */
  const lookForCovered = (renderer: WebGLRenderer, mainMatrix: ArrayLike<number>): void => {
    const asked = cover;
    if (!asked) return;
    const canvas = map.getCanvas();
    const width = Math.max(1, Math.ceil(canvas.width / COVER_SCALE));
    const height = Math.max(1, Math.ceil(canvas.height / COVER_SCALE));
    let pass = held.coverPass;
    if (!pass) {
      pass = held.coverPass = {
        target: new WebGLRenderTarget(width, height),
        // Both sides: a wall seen from behind hides what is beyond it all the same.
        material: onGround(
          new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide }),
          ground.uniforms
        ),
        picture: { pixels: new Uint8Array(width * height * 4), width, height },
        key: '',
        atMs: -Infinity,
        pending: false,
      };
    }
    const matrix = sceneMatrix(mainMatrix);
    const key = `${matrix.elements.join()}|${ground.readAtMs}|${asked.points.length}|${width}x${height}`;
    if (key === pass.key) return;
    const now = performance.now();
    if (now - pass.atMs < COVER_EVERY_MS) {
      pass.pending = true;
      return;
    }
    pass.key = key;
    pass.atMs = now;
    pass.pending = false;
    if (pass.picture.width !== width || pass.picture.height !== height) {
      pass.target.setSize(width, height);
      pass.picture = { pixels: new Uint8Array(width * height * 4), width, height };
    }
    const eye = eyeNow();
    showDetails(eye);
    // Lamps and their light hide nothing.
    const glows = [held.lamps, held.pools].filter((glow) => glow !== null && glow.visible) as (
      Mesh | Points
    )[];
    for (const glow of glows) glow.visible = false;
    held.camera.projectionMatrix = matrix;
    held.scene.overrideMaterial = pass.material;
    renderer.resetState();
    renderer.setRenderTarget(pass.target);
    // Where nothing is drawn the picture says "as far as can be".
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(held.scene, held.camera);
    renderer.readRenderTargetPixels(pass.target, 0, 0, width, height, pass.picture.pixels);
    renderer.setRenderTarget(null);
    renderer.resetState();
    held.scene.overrideMaterial = null;
    for (const glow of glows) glow.visible = true;
    const heightAt = map.getTerrain() ? terrainAt : null;
    const covered = coveredPoints(
      asked.points.map((point) => {
        const at = maplibregl.MercatorCoordinate.fromLngLat([point.longitude, point.latitude], 0);
        const x = (at.x - sea.x) / perMetre;
        const z = (at.y - sea.y) / perMetre;
        return { id: point.id, x, y: heightAt ? heightAt(x, z) - ground.baseM : 0, z };
      }),
      pass.picture,
      matrix.elements,
      eye
    );
    // Told once the map has finished this frame: the answer changes what it draws.
    setTimeout(() => {
      if (cover === asked && !isMapRemoved(map)) asked.tell(covered);
    }, 0);
  };

  const layer: maplibregl.CustomLayerInterface = {
    id: LAYER_ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      // Kept when the layer goes back on the map after a basemap change: same canvas, same scene.
      held.renderer ??= new WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      held.renderer.autoClear = false;
      // The new basemap's terrain is read from the start.
      markStale();
      map.on('terrain', markStale);
      map.on('sourcedata', markStale);
      map.on('zoom', markStale);
      map.on('idle', settle);
      held.unwatch = () => {
        map.off('terrain', markStale);
        map.off('sourcedata', markStale);
        map.off('zoom', markStale);
        map.off('idle', settle);
      };
    },
    prerender(_gl, args) {
      const renderer = held.renderer;
      if (!renderer || !cover || coverPaused || map.getZoom() < MIN_ZOOM) return;
      lookForCovered(renderer, args.defaultProjectionData.mainMatrix);
    },
    render(_gl, args) {
      const renderer = held.renderer;
      if (!renderer || map.getZoom() < MIN_ZOOM) return;
      if (ground.stale && performance.now() - ground.readAtMs >= GROUND_READ_EVERY_MS) {
        readTerrain();
      }
      const eye = eyeNow();
      if (held.details.length > 0) showDetails(eye);
      if (held.parked.length > 0) showParked(eye);
      if (held.socks.length > 0) showSocks(eye);
      AIR.uAirEye.value.set(eye.x, eye.y, eye.z);
      held.camera.projectionMatrix = sceneMatrix(args.defaultProjectionData.mainMatrix);
      renderer.resetState();
      // The map resizes its canvas itself; three only needs to know how large it is now.
      const canvas = map.getCanvas();
      renderer.setViewport(0, 0, canvas.width, canvas.height);
      renderer.render(held.scene, held.camera);
    },
    onRemove() {
      free(held);
      if (drawn === held) drawn = null;
    },
  };
  held.layer = layer;
  map.addLayer(layer, sceneBeforeId(map));
  map.triggerRepaint();
}

/**
 * Takes the buildings off the map at once. Never put off until the style has settled: the
 * next airport's layer has the same id, and a removal that ran late would take that one.
 */
export function removeAirportBuildingScene(map: maplibregl.Map): void {
  asked++;
  if (map.getStyle() && map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
  // A layer a basemap change dropped was never told: what it held is let go of here.
  if (drawn) {
    free(drawn);
    drawn = null;
  }
}

/**
 * Asks which of these points on the ground the buildings hide, and has `tell` called with their
 * ids whenever the view changes while buildings are drawn. Null stops asking.
 */
export function setAirportBuildingSceneCover(
  map: maplibregl.Map,
  points: readonly CoverPoint[] | null,
  tell: (covered: number[]) => void = () => undefined
): void {
  cover = points && points.length > 0 ? { points, tell } : null;
  if (drawn?.coverPass) drawn.coverPass.key = '';
  if (cover && drawn && map.getLayer(LAYER_ID)) map.triggerRepaint();
}

/** Stops, or takes up again, looking for the points the buildings hide. */
export function pauseAirportBuildingSceneCover(paused: boolean): void {
  coverPaused = paused;
  if (!paused && drawn?.coverPass) drawn.coverPass.key = '';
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

/**
 * The air the buildings are seen through: how far one can see and the haze's colour (each
 * channel 0 to 1). Null is clear air, as the map shows them outside the view from the tower.
 */
export function setAirportBuildingSceneAir(
  map: maplibregl.Map,
  air: { perMetre: number; colour: readonly [number, number, number] } | null
): void {
  AIR.uAirPerMetre.value = air?.perMetre ?? 0;
  if (air) AIR.uAirColour.value.set(...air.colour);
  if (drawn && map.getLayer(LAYER_ID)) map.triggerRepaint();
}

/**
 * The wind the windsocks stand in: where it blows from and how hard. Null, or no wind, hangs
 * them down the pole.
 */
export function setAirportBuildingSceneWind(
  map: maplibregl.Map,
  blowing: { from: TrueDegrees; speedKt: Knots } | null
): void {
  wind = blowing;
  if (drawn && map.getLayer(LAYER_ID)) map.triggerRepaint();
}
