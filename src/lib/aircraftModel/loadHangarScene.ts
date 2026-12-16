import * as path from 'path';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type {
  AircraftModel,
  AircraftModelPart,
  HangarLight,
  HangarScene,
} from '@/types/aircraftModel';
import { type AgpPlacement, parseAgp } from './agp';
import { createTextureStore, isInside, readIfFile } from './modelFiles';
import { type Obj8Light, type Obj8Model, parseObj8 } from './obj8';

/** X-Plane's airport scenery library, inside the X-Plane folder. */
export const AIRPORT_SCENERY_DIR = path.join('Resources', 'default scenery', 'airport scenery');
/** Laminar's 88 m maintenance hangar with its interior, lights and open door. */
const HANGAR_AGP = path.join('Common_Elements', 'Hangars', 'hangar_88x86_1_open.agp');

/**
 * The two light definitions the hangar uses, as `lights.txt` (X-Plane 12, "V12 PHOTOMETRIC")
 * lists their parameters. `sodium_flood` has a fixed colour there; the spot carries its own.
 */
function decodeLight(light: Obj8Light): Omit<HangarLight, 'position'> | null {
  const v = light.params.map((value) => parseFloat(value));
  const at = (i: number) => v[i] ?? 0;
  if (light.name === 'spot_params_sp_pm') {
    // R G B A INTENSITY DX DY DZ WIDTH
    return {
      color: [at(0), at(1), at(2)],
      intensity: at(4),
      direction: [at(5), at(6), at(7)],
      coneCos: at(8),
    };
  }
  if (light.name === 'sodium_flood_XYZBTSS_pm') {
    // DX DY DZ A INTENSITY WIDTH UNUSED
    return {
      color: [1, 0.463, 0.176],
      intensity: at(4),
      direction: [at(0), at(1), at(2)],
      coneCos: at(5),
    };
  }
  return null;
}

/** Turns a vector by a placement's heading: clockwise from north seen from above, z south. */
export function turn(x: number, z: number, heading: number): [number, number] {
  const angle = toRadians(heading);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - z * sin, x * sin + z * cos];
}

export function emptyModel(textures: AircraftModel['textures']): AircraftModel {
  return {
    parts: [],
    lights: [],
    textures,
    boundsMin: [Infinity, Infinity, Infinity],
    boundsMax: [-Infinity, -Infinity, -Infinity],
    triangleCount: 0,
  };
}

export function addParts(
  model: AircraftModel,
  obj: Obj8Model,
  placement: AgpPlacement,
  texture: string | null,
  normalMap: string | null
): void {
  for (const mesh of obj.meshes) {
    const positions = new Float32Array(mesh.positions);
    const normals = new Float32Array(mesh.normals);
    for (let i = 0; i < positions.length; i += 3) {
      const [x, z] = turn(positions[i] ?? 0, positions[i + 2] ?? 0, placement.heading);
      const point = [x + placement.x, (positions[i + 1] ?? 0) + placement.height, z + placement.z];
      for (const axis of [0, 1, 2] as const) {
        const value = point[axis] ?? 0;
        positions[i + axis] = value;
        if (value < model.boundsMin[axis]) model.boundsMin[axis] = value;
        if (value > model.boundsMax[axis]) model.boundsMax[axis] = value;
      }
      const [nx, nz] = turn(normals[i] ?? 0, normals[i + 2] ?? 0, placement.heading);
      normals[i] = nx;
      normals[i + 2] = nz;
    }
    model.triangleCount += positions.length / 9;
    const part: AircraftModelPart = {
      positions,
      normals,
      uvs: mesh.uvs,
      doubleSided: mesh.doubleSided,
      glass: false,
      texture,
      normalMap,
      normalMetalness: obj.header.normalMetalness,
    };
    model.parts.push(part);
  }
}

/**
 * X-Plane's own hangar for the 3D preview, read from the installation: the interior,
 * the lamps with the light each one declares, and the door. The outer shell is left out, so the
 * walls vanish when seen from behind and the camera can stand outside. Objects the assembly
 * takes from the scenery library (`lib/...`: barrels, bollards) are not placed. Null when the
 * installation has no such hangar.
 *
 * @param sceneryRoot X-Plane's airport scenery folder; nothing outside it is read
 */
export async function loadHangarScene(sceneryRoot: string): Promise<HangarScene | null> {
  const agpPath = path.join(sceneryRoot, HANGAR_AGP);
  const agp = await readIfFile(agpPath);
  if (!agp) return null;
  const agpDir = path.dirname(agpPath);
  const { textures, load } = createTextureStore(sceneryRoot, [sceneryRoot], sceneryRoot);
  const structure = emptyModel(textures);
  const door = emptyModel(textures);
  const lights: HangarLight[] = [];
  const parsed = new Map<string, Obj8Model | null>();

  for (const placement of parseAgp(agp.toString('utf-8'))) {
    const name = placement.object;
    // The outer shell would hide the aircraft from a camera outside the walls, and the floor
    // tiles are a picture made to be seen from the air: the preview lays its own floor.
    if (name.startsWith('lib/') || /_(ext\d*|tiles)\.obj$/i.test(name)) continue;
    const objPath = path.resolve(agpDir, name);
    if (!isInside(sceneryRoot, objPath)) continue;
    let obj = parsed.get(name);
    if (obj === undefined) {
      const text = await readIfFile(objPath);
      obj = text ? parseObj8(text.toString('utf-8')) : null;
      parsed.set(name, obj);
      await yieldToEventLoop();
    }
    if (!obj) continue;

    const objDir = path.dirname(objPath);
    const texture = await load(objDir, obj.header.texture);
    const normalMap = await load(objDir, obj.header.normal);
    addParts(/_door\d*\.obj$/i.test(name) ? door : structure, obj, placement, texture, normalMap);

    for (const light of obj.lights) {
      const decoded = decodeLight(light);
      if (!decoded) continue;
      const [x, z] = turn(light.position[0], light.position[2], placement.heading);
      const [dx, dz] = turn(decoded.direction[0], decoded.direction[2], placement.heading);
      lights.push({
        ...decoded,
        position: [x + placement.x, light.position[1] + placement.height, z + placement.z],
        direction: [dx, decoded.direction[1], dz],
      });
    }
  }

  if (structure.parts.length === 0) return null;
  return { structure, door: door.parts.length > 0 ? door : null, lights };
}
