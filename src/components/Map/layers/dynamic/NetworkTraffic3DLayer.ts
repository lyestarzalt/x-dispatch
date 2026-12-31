/**
 * Online traffic as 3D aircraft once the map is close enough to see them: each pilot's type in
 * its airline's paint, from the model packages the pilot has installed, standing on the apron
 * or flying at its altitude. Drawn by three.js inside the map's own WebGL context, as the
 * airport buildings are, so the two share depth.
 *
 * Positions are metres about an origin (x east, y up, z south) given with the aircraft;
 * each frame the map's projection is joined to the transform that puts that origin on the map.
 */
import * as maplibregl from 'maplibre-gl';
import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Camera,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Scene,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { decodeTexture } from '@/components/dialogs/LaunchDialog/components/aircraft3d/buildAircraft';
import { sceneLight } from '@/lib/airportBuildings/sceneLight';
import { isMapSeen } from '@/lib/map/mapSeen';
import { GLIDE_MAX_MS } from '@/lib/trafficModels/glide';
import { TRAFFIC_3D_MIN_ZOOM } from '@/lib/trafficModels/trafficAircraft';
import type { TrafficModel, TrafficModelPiece } from '@/lib/trafficModels/types';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { smoothstep } from '@/lib/utils/math';
import type { Degrees, Meters, MetersPerSecond, Milliseconds, TrueDegrees } from '@/types/units';
import { isMapRemoved } from '../types';

const LAYER_ID = 'network-traffic-3d';
export const NETWORK_TRAFFIC_3D_LAYER_IDS = [LAYER_ID];

/** Models kept on the graphics card before those no aircraft uses are let go. */
const MAX_MODELS = 220;
const ANISOTROPY = 4;
/** An aircraft whose airline has no paint in the packages: bare white, as a pilot client shows. */
const UNPAINTED = 0xe6e8eb;

/** How long an aircraft takes to slide from where it was drawn to where a new report puts it. */
const SETTLE_MS: Milliseconds = 3000;
/** A new report further off than this is a new place, not a correction: no slide. */
const SETTLE_WITHIN_M: Meters = 400;
/** Under this an aircraft is not worth a redraw of the map for. */
const MOVING_ABOVE_MPS: MetersPerSecond = 0.3;

/** One aircraft to draw. */
export interface Traffic3DAircraft {
  /** The pilot's id on its network, by which it is followed from one report to the next. */
  id: number;
  /** The key its model was added under. */
  model: string;
  /** Where it was last reported, when that report came, and how it moves on from there. */
  latitude: Degrees;
  longitude: Degrees;
  reportedAtMs: Milliseconds;
  track: TrueDegrees;
  speedMps: MetersPerSecond;
  /** Above sea level; null for one on the ground, which stands on the terrain. */
  altitudeM: Meters | null;
  heading: TrueDegrees;
  gearDown: boolean;
}

type Surface = [BufferGeometry, MeshLambertMaterial];

interface HeldModel {
  gearDown: Surface[];
  gearUp: Surface[];
  texture: Texture | null;
}

/** An aircraft on the map: where its report put it, and how it is carried on between reports. */
interface Flying {
  group: Group;
  /** Metres about the origin at the moment of the report. */
  reported: Vector3;
  /** Metres a second in the same frame. */
  velocity: Vector3;
  reportedAtMs: Milliseconds;
  /** How far the last report moved it from where it was drawn; worn off over `SETTLE_MS`. */
  correction: Vector3;
  correctedAtMs: Milliseconds;
}

/** Where an aircraft is drawn at a moment. */
function placeAt(flying: Flying, nowMs: Milliseconds, out: Vector3): Vector3 {
  const carried = Math.max(0, Math.min(nowMs - flying.reportedAtMs, GLIDE_MAX_MS)) / 1000;
  const left = 1 - smoothstep(nowMs - flying.correctedAtMs, 0, SETTLE_MS);
  return out
    .copy(flying.reported)
    .addScaledVector(flying.velocity, carried)
    .addScaledVector(flying.correction, left);
}

interface Drawn {
  renderer: WebGLRenderer | null;
  scene: Scene;
  camera: Camera;
  ambient: AmbientLight;
  sun: DirectionalLight;
  aircraft: Group;
  flying: Map<number, Flying>;
  models: Map<string, HeldModel>;
  origin: { latitude: Degrees; longitude: Degrees };
  /** The map layer that draws this, and the layer it goes under, to put it back as it is. */
  layer: maplibregl.CustomLayerInterface | null;
  beforeId: string | undefined;
}

let drawn: Drawn | null = null;
/**
 * Whether the camera is on one aircraft. Beside one at altitude the map's zoom is low (the
 * camera is far from the ground it looks at), and the zoom alone would hide the models.
 */
let closeView = false;

/** Says whether the camera is held on one aircraft, so models are drawn at any zoom. */
export function setTraffic3DCloseView(map: maplibregl.Map, on: boolean): void {
  if (closeView === on) return;
  closeView = on;
  map.triggerRepaint();
}
/** The models being decoded, so one asked for twice is built once. */
const building = new Map<string, Promise<void>>();

function freeModel(model: HeldModel): void {
  const materials = new Set<MeshLambertMaterial>();
  for (const [geometry, material] of [...model.gearDown, ...model.gearUp]) {
    geometry.dispose();
    materials.add(material);
  }
  for (const material of materials) material.dispose();
  model.texture?.dispose();
}

function geometryOf(piece: TrafficModelPiece): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(piece.positions, 3));
  // Normals come as signed bytes, read as -1 to 1.
  geometry.setAttribute('normal', new BufferAttribute(piece.normals, 3, true));
  geometry.setAttribute('uv', new BufferAttribute(piece.uvs, 2));
  geometry.setIndex(new BufferAttribute(piece.indices, 1));
  return geometry;
}

/** The layer on the map, added when it is not there yet. */
function ensureLayer(map: maplibregl.Map, beforeId: string | undefined): Drawn {
  if (drawn) {
    drawn.beforeId = beforeId ?? drawn.beforeId;
    putBack(map, drawn);
    return drawn;
  }
  const scene = new Scene();
  const ambient = new AmbientLight();
  const sun = new DirectionalLight();
  const aircraft = new Group();
  scene.add(ambient, sun, aircraft);
  const centre = map.getCenter();
  const held: Drawn = {
    renderer: null,
    scene,
    camera: new Camera(),
    ambient,
    sun,
    aircraft,
    flying: new Map(),
    models: new Map(),
    origin: { latitude: centre.lat, longitude: centre.lng },
    layer: null,
    beforeId,
  };
  drawn = held;
  const upright = new Matrix4().makeRotationX(Math.PI / 2);

  const layer: maplibregl.CustomLayerInterface = {
    id: LAYER_ID,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      // Kept when the layer goes back on the map after a basemap change: same canvas, same models.
      held.renderer ??= new WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      held.renderer.autoClear = false;
    },
    render(_gl, args) {
      const renderer = held.renderer;
      if (!renderer || held.aircraft.children.length === 0) return;
      if (map.getZoom() < TRAFFIC_3D_MIN_ZOOM && !closeView) return;
      const origin = maplibregl.MercatorCoordinate.fromLngLat(
        [held.origin.longitude, held.origin.latitude],
        0
      );
      const scale = origin.meterInMercatorCoordinateUnits();
      const place = new Matrix4()
        .makeTranslation(origin.x, origin.y, origin.z)
        .scale(new Vector3(scale, -scale, scale))
        .multiply(upright);
      held.camera.projectionMatrix = new Matrix4()
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(place);
      // Each aircraft where it is by now, carried on from its last report.
      const now = Date.now();
      let moving = false;
      for (const flying of held.flying.values()) {
        placeAt(flying, now, flying.group.position);
        moving ||=
          now - flying.correctedAtMs < SETTLE_MS ||
          (now - flying.reportedAtMs < GLIDE_MAX_MS &&
            flying.velocity.lengthSq() > MOVING_ABOVE_MPS ** 2);
      }
      renderer.resetState();
      const canvas = map.getCanvas();
      renderer.setViewport(0, 0, canvas.width, canvas.height);
      renderer.render(held.scene, held.camera);
      // The map draws again only while something moves and somebody can see it.
      if (moving && isMapSeen()) map.triggerRepaint();
    },
    onRemove() {
      release(held);
    },
  };
  held.layer = layer;
  putBack(map, held);
  return held;
}

/** Lets go of what a layer held on the graphics card. */
function release(held: Drawn): void {
  for (const model of held.models.values()) freeModel(model);
  held.models.clear();
  held.renderer?.dispose();
  held.renderer = null;
  held.layer = null;
  if (drawn === held) drawn = null;
}

/**
 * Puts the layer on the map when it is not there. A basemap change can drop it without telling
 * it; the models are still on the graphics card, so it goes back as it is.
 */
function putBack(map: maplibregl.Map, held: Drawn): void {
  if (!held.layer || map.getLayer(LAYER_ID)) return;
  const { beforeId } = held;
  map.addLayer(held.layer, beforeId && map.getLayer(beforeId) ? beforeId : undefined);
}

/** Whether aircraft are meant to be drawn and their layer is no longer on the map. */
export function traffic3DMissing(map: maplibregl.Map): boolean {
  return drawn !== null && drawn.flying.size > 0 && !map.getLayer(LAYER_ID);
}

/** The models on the graphics card now, by key. */
export function hasTraffic3DModel(key: string): boolean {
  return drawn?.models.has(key) ?? false;
}

/**
 * Puts a model on the graphics card under its key, ready for `setTraffic3DAircraft`. Does
 * nothing when it is there already or the map has gone meanwhile.
 */
export function addTraffic3DModel(
  map: maplibregl.Map,
  key: string,
  model: TrafficModel,
  beforeId?: string
): Promise<void> {
  const held = ensureLayer(map, beforeId);
  if (held.models.has(key)) return Promise.resolve();
  const running = building.get(key);
  if (running) return running;
  const build = (async () => {
    const texture = model.texture
      ? await decodeTexture(model.texture, true, ANISOTROPY, false, 512)
      : null;
    if (isMapRemoved(map) || drawn !== held) {
      texture?.dispose();
      return;
    }
    const materials = new Map<boolean, MeshLambertMaterial>();
    const surface = (piece: TrafficModelPiece): Surface => {
      let material = materials.get(piece.doubleSided);
      if (!material) {
        // Drawn solid whatever the paint's alpha holds: no sorting, one pass an aircraft.
        material = new MeshLambertMaterial({
          map: texture,
          color: texture ? 0xffffff : UNPAINTED,
          side: piece.doubleSided ? DoubleSide : FrontSide,
        });
        materials.set(piece.doubleSided, material);
      }
      return [geometryOf(piece), material];
    };
    held.models.set(key, {
      gearDown: model.gearDown.map(surface),
      gearUp: model.gearUp.map(surface),
      texture,
    });
  })().finally(() => building.delete(key));
  building.set(key, build);
  return build;
}

/**
 * The aircraft to draw from now on, lit for a moment of the day. One whose model has not been
 * added is left out. Models no aircraft uses are let go once there are many. `around` is a
 * place among them (the open airport, the selected aircraft) that positions are measured from.
 */
export function setTraffic3DAircraft(
  map: maplibregl.Map,
  aircraft: readonly Traffic3DAircraft[],
  around: { latitude: Degrees; longitude: Degrees },
  timeMs: number
): void {
  const held = drawn;
  if (!held) return;
  if (aircraft.length > 0) putBack(map, held);
  if (!map.getLayer(LAYER_ID)) return;
  const origin = maplibregl.MercatorCoordinate.fromLngLat([around.longitude, around.latitude], 0);
  const metre = origin.meterInMercatorCoordinateUnits();

  // Where each aircraft is drawn right now is kept, so a new report slides it and does not
  // snap it. A different origin puts every number in another frame: nothing to slide from.
  const sameOrigin =
    held.origin.latitude === around.latitude && held.origin.longitude === around.longitude;
  held.origin = { latitude: around.latitude, longitude: around.longitude };
  const now = Date.now();
  const before = held.flying;
  held.flying = new Map();
  held.aircraft.clear();
  const used = new Set<string>();
  const drawnAt = new Vector3();
  for (const one of aircraft) {
    const model = held.models.get(one.model);
    if (!model) continue;
    used.add(one.model);
    const altitude = one.altitudeM ?? map.queryTerrainElevation([one.longitude, one.latitude]) ?? 0;
    const at = maplibregl.MercatorCoordinate.fromLngLat([one.longitude, one.latitude], altitude);
    // A metre is a little longer on the map away from the origin's latitude.
    const size = at.meterInMercatorCoordinateUnits() / metre;
    const course = toRadians(one.track);
    const flying: Flying = {
      group: new Group(),
      reported: new Vector3(
        (at.x - origin.x) / metre,
        (at.z - origin.z) / metre,
        (at.y - origin.y) / metre
      ),
      // North is -z here.
      velocity: new Vector3(Math.sin(course), 0, -Math.cos(course)).multiplyScalar(
        one.speedMps * size
      ),
      reportedAtMs: one.reportedAtMs,
      correction: new Vector3(),
      correctedAtMs: now,
    };
    const was = sameOrigin ? before.get(one.id) : undefined;
    if (was) {
      flying.correction.copy(placeAt(was, now, drawnAt)).sub(placeAt(flying, now, new Vector3()));
      if (flying.correction.length() > SETTLE_WITHIN_M) flying.correction.set(0, 0, 0);
    }
    const { group } = flying;
    placeAt(flying, now, group.position);
    // A heading turns clockwise seen from above, the other way from a turn about y.
    group.rotation.y = -toRadians(one.heading);
    group.scale.setScalar(size);
    for (const [geometry, material] of one.gearDown ? model.gearDown : model.gearUp) {
      const mesh = new Mesh(geometry, material);
      // The camera here is the map's projection alone, which three cannot cull against.
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    held.aircraft.add(group);
    held.flying.set(one.id, flying);
  }
  if (held.models.size > MAX_MODELS) {
    for (const [key, model] of held.models) {
      if (used.has(key)) continue;
      freeModel(model);
      held.models.delete(key);
    }
  }
  const light = sceneLight(timeMs, around.latitude, around.longitude);
  held.ambient.intensity = light.ambientIntensity;
  held.ambient.color.set(light.ambientColor);
  held.sun.intensity = light.sunIntensity;
  held.sun.position.set(...light.sunDirection);
  map.triggerRepaint();
}

/**
 * Where an aircraft is drawn at a moment, in the map's world units (`MercatorCoordinate`), so
 * a camera can stay on what is on screen and not on the bare report. Null for one not drawn.
 */
export function traffic3DPlace(
  id: number,
  atMs: Milliseconds
): { x: number; y: number; z: number } | null {
  const flying = drawn?.flying.get(id);
  if (!drawn || !flying) return null;
  const { latitude, longitude } = drawn.origin;
  const origin = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], 0);
  const metre = origin.meterInMercatorCoordinateUnits();
  const at = placeAt(flying, atMs, new Vector3());
  return { x: origin.x + at.x * metre, y: origin.y + at.z * metre, z: origin.z + at.y * metre };
}

/** Takes the aircraft and their models off the map. */
export function removeNetworkTraffic3D(map: maplibregl.Map): void {
  if (map.getStyle() && map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
  // A layer a basemap change dropped was never told: what it held is let go of here.
  if (drawn) release(drawn);
}
