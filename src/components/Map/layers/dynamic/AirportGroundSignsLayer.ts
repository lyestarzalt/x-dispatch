/**
 * The signs and letters an airport's scenery paints on the ground (`drapedSigns.ts`): small
 * pieces cut from X-Plane's sheets of characters, laid flat where the tile puts them. Drawn by
 * three.js inside the map's own WebGL context, in the map's layer order: over the ground,
 * under the painted lines.
 */
import * as maplibregl from 'maplibre-gl';
import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Scene,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { decodeTexture } from '@/components/dialogs/LaunchDialog/components/aircraft3d/buildAircraft';
import type { AirportGround } from '@/lib/airportGround/loadAirportGround';
import type { Degrees } from '@/types/units';
import { isMapRemoved } from '../types';
import { AIRPORT_GROUND_SIGNS_LAYER_ID, airportGroundSignsBeforeId } from './AirportGroundLayer';

/** A painted letter is a metre high: further out it is less than a pixel. */
const MIN_ZOOM = 16;
const ANISOTROPY = 8;

interface Drawn {
  key: string;
  renderer: WebGLRenderer | null;
  scene: Scene;
  camera: Camera;
  textures: Texture[];
  geometries: BufferGeometry[];
  materials: MeshBasicMaterial[];
}

let drawn: Drawn | null = null;
let asked = 0;

function free(held: Omit<Drawn, 'key' | 'renderer' | 'camera'> & { renderer?: unknown }): void {
  for (const texture of held.textures) texture.dispose();
  for (const geometry of held.geometries) geometry.dispose();
  for (const material of held.materials) material.dispose();
}

/**
 * Puts an airport's painted signs on the map; `key` names what is shown, so the same signs are
 * not built twice. `origin` is the place the pieces are measured from (the airport).
 */
export async function showAirportGroundSigns(
  map: maplibregl.Map,
  key: string,
  ground: Pick<AirportGround, 'signs' | 'sheets'>,
  origin: { latitude: Degrees; longitude: Degrees }
): Promise<void> {
  if (drawn?.key === key && map.getLayer(AIRPORT_GROUND_SIGNS_LAYER_ID)) return;
  const mine = ++asked;
  const at = maplibregl.MercatorCoordinate.fromLngLat([origin.longitude, origin.latitude], 0);
  const metre = at.meterInMercatorCoordinateUnits();
  const scene = new Scene();
  const built = {
    scene,
    textures: [] as Texture[],
    geometries: [] as BufferGeometry[],
    materials: [] as MeshBasicMaterial[],
  };
  for (const sign of ground.signs) {
    const source = ground.sheets[sign.sheet];
    const texture = source ? await decodeTexture(source, true, ANISOTROPY) : null;
    if (!texture) continue;
    built.textures.push(texture);
    // Metres about the origin: x east, y up, z south, as the map's other 3D layers have it.
    const positions = new Float32Array((sign.corners.length / 2) * 3);
    for (let i = 0; i * 2 < sign.corners.length; i++) {
      const corner = maplibregl.MercatorCoordinate.fromLngLat(
        [sign.corners[i * 2] ?? 0, sign.corners[i * 2 + 1] ?? 0],
        0
      );
      positions[i * 3] = (corner.x - at.x) / metre;
      positions[i * 3 + 2] = (corner.y - at.y) / metre;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new BufferAttribute(sign.uvs, 2));
    geometry.setIndex(new BufferAttribute(sign.indices, 1));
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: DoubleSide,
      // Paint on the ground: the map's layer order decides what covers it, not depth.
      depthTest: false,
      depthWrite: false,
    });
    built.geometries.push(geometry);
    built.materials.push(material);
    const mesh = new Mesh(geometry, material);
    // The camera here is the map's projection alone, which three cannot cull against.
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  if (isMapRemoved(map) || mine !== asked || built.geometries.length === 0) {
    free(built);
    if (mine === asked && !isMapRemoved(map)) removeAirportGroundSigns(map);
    return;
  }
  if (map.getLayer(AIRPORT_GROUND_SIGNS_LAYER_ID)) map.removeLayer(AIRPORT_GROUND_SIGNS_LAYER_ID);
  const held: Drawn = { key, renderer: null, camera: new Camera(), ...built };
  drawn = held;
  const upright = new Matrix4().makeRotationX(Math.PI / 2);
  const { latitude, longitude } = origin;

  const layer: maplibregl.CustomLayerInterface = {
    id: AIRPORT_GROUND_SIGNS_LAYER_ID,
    type: 'custom',
    renderingMode: '2d',
    onAdd(_map, gl) {
      held.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
      held.renderer.autoClear = false;
    },
    render(_gl, args) {
      const renderer = held.renderer;
      if (!renderer || map.getZoom() < MIN_ZOOM) return;
      const groundM = map.queryTerrainElevation([longitude, latitude]) ?? 0;
      const place = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], groundM);
      const scale = place.meterInMercatorCoordinateUnits();
      held.camera.projectionMatrix = new Matrix4()
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(
          new Matrix4()
            .makeTranslation(place.x, place.y, place.z)
            .scale(new Vector3(scale, -scale, scale))
            .multiply(upright)
        );
      renderer.resetState();
      const canvas = map.getCanvas();
      renderer.setViewport(0, 0, canvas.width, canvas.height);
      renderer.render(held.scene, held.camera);
    },
    onRemove() {
      free(held);
      held.renderer?.dispose();
      if (drawn === held) drawn = null;
    },
  };
  map.addLayer(layer, airportGroundSignsBeforeId(map));
  map.triggerRepaint();
}

/** Takes the painted signs off the map at once. */
export function removeAirportGroundSigns(map: maplibregl.Map): void {
  asked++;
  if (map.getStyle() && map.getLayer(AIRPORT_GROUND_SIGNS_LAYER_ID)) {
    map.removeLayer(AIRPORT_GROUND_SIGNS_LAYER_ID);
  }
}
