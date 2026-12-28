import * as path from 'path';
import { Vector3 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import type {
  AircraftModel,
  AircraftModelPart,
  HangarLight,
  HangarPropLayout,
  HangarScene,
  PartSurface,
  SeenLamp,
} from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import { type AgpPlacement, parseAgp } from './agp';
import { HANGAR_PROPS, propPlacement } from './hangarProps';
import { type LightTable, resolveLight } from './lightTable';
import {
  createTextureStore,
  isInside,
  layerOf,
  loadLits,
  loadSurface,
  pictureOnly,
  readIfFile,
  reportUnread,
} from './modelFiles';
import { type Obj8Light, type Obj8Model, parseObj8 } from './obj8';

/** X-Plane's airport scenery library, inside the X-Plane folder. */
export const AIRPORT_SCENERY_DIR = path.join('Resources', 'default scenery', 'airport scenery');
/** Laminar's 88 m maintenance hangar with its interior, lights and open door. */
const HANGAR_AGP = path.join('Common_Elements', 'Hangars', 'hangar_88x86_1_open.agp');

/**
 * The lamps a light an object names stands for: each steady beam X-Plane's light table gives
 * it (see `resolveLight`), in the object's own space. A light the table does not have, or one
 * that only shows and throws nothing, gives none.
 */
export function decodeLight(light: Obj8Light, table: LightTable): Omit<HangarLight, 'position'>[] {
  const resolved = resolveLight(table, light.name, light.params);
  if (!resolved) return [];
  return resolved.thrown.flatMap((thrown) =>
    thrown.direction && !thrown.flash
      ? [
          {
            color: thrown.color,
            intensity: thrown.intensity,
            direction: thrown.direction,
            coneCos: thrown.width,
          },
        ]
      : []
  );
}

/** Turns a vector by a placement's heading: clockwise from north seen from above, z south. */
export function turn(x: number, z: number, heading: number): [number, number] {
  const angle = toRadians(heading);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [x * cos - z * sin, x * sin + z * cos];
}

/** The lamps an object declares, where a placement puts them and turned with it. */
export function placedLamps(
  obj: Obj8Model,
  placement: AgpPlacement,
  table: LightTable
): HangarLight[] {
  const lamps: HangarLight[] = [];
  for (const light of obj.lights) {
    for (const decoded of decodeLight(light, table)) {
      lamps.push({
        ...decoded,
        position: placedPoint(light.position, placement),
        direction: placedDirection(decoded.direction, light, placement),
      });
    }
  }
  return lamps;
}

function placedPoint(
  point: [number, number, number],
  placement: AgpPlacement
): [Meters, Meters, Meters] {
  const [x, z] = turn(point[0], point[2], placement.heading);
  return [x + placement.x, point[1] + placement.height, z + placement.z];
}

/** A direction a light's values give, turned by the animations round the light and its placement. */
function placedDirection(
  direction: [number, number, number],
  light: Obj8Light,
  placement: AgpPlacement
): [number, number, number] {
  const turned = new Vector3(...direction).transformDirection(light.orientation);
  const [dx, dz] = turn(turned.x, turned.z, placement.heading);
  return [dx, turned.y, dz];
}

/** The lamps an object declares as the eye sees them, where a placement puts them. */
export function placedSeenLamps(
  obj: Obj8Model,
  placement: AgpPlacement,
  table: LightTable
): SeenLamp[] {
  const lamps: SeenLamp[] = [];
  for (const light of obj.lights) {
    // Only a turn about the vertical is carried on: the one X-Plane's beacons make.
    const upright = light.spin && Math.abs(light.spin.axis[1]) > 0.99 ? light.spin : null;
    const pivot = upright ? placedPoint(upright.pivot, placement) : null;
    for (const seen of resolveLight(table, light.name, light.params)?.seen ?? []) {
      lamps.push({
        position: placedPoint(light.position, placement),
        color: seen.color,
        intensity: seen.intensity,
        direction: seen.direction ? placedDirection(seen.direction, light, placement) : null,
        width: seen.width,
        flash: seen.flash ? [seen.flash.frequency, seen.flash.phase, seen.flash.amplitude] : null,
        byDay: seen.byDay,
        spinAbout: pivot ? [pivot[0], pivot[2]] : null,
      });
    }
  }
  return lamps;
}

export function emptyModel(textures: AircraftModel['textures']): AircraftModel {
  return {
    parts: [],
    lights: [],
    textures,
    boundsMin: [Infinity, Infinity, Infinity],
    boundsMax: [-Infinity, -Infinity, -Infinity],
    triangleCount: 0,
    placed: [],
  };
}

export function addParts(
  model: AircraftModel,
  obj: Obj8Model,
  placement: AgpPlacement,
  surface: PartSurface,
  /** The surface of the triangles draped on the ground, when the object names one. */
  drapedSurface: PartSurface = surface,
  /** The night texture of each mesh, in their order (see `loadLits`). */
  lits: AircraftModelPart['lit'][] = []
): void {
  const min: [number, number] = [Infinity, Infinity];
  const max: [number, number] = [-Infinity, -Infinity];
  for (const [index, mesh] of obj.meshes.entries()) {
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
      min[0] = Math.min(min[0], point[0] ?? 0);
      min[1] = Math.min(min[1], point[2] ?? 0);
      max[0] = Math.max(max[0], point[0] ?? 0);
      max[1] = Math.max(max[1], point[2] ?? 0);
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
      ...(mesh.draped ? drapedSurface : surface),
      layer: layerOf(mesh),
      blend: mesh.blend,
      lit: lits[index],
    };
    model.parts.push(part);
  }
  if (obj.meshes.length > 0) {
    model.placed?.push({ object: placement.object.split('/').pop() ?? '', min, max });
  }
}

/**
 * X-Plane's own hangar for the 3D preview, read from the installation: the interior, the lamps
 * with the light each one declares, the door, equipment along the walls, and the outer shell
 * apart from the rest (the interior's walls vanish when seen from behind, so a camera can
 * circle outside them). Objects the assembly takes from the scenery library (`lib/...`:
 * barrels and bollards behind the building) are not placed. Null when the installation has no
 * such hangar.
 *
 * @param sceneryRoot X-Plane's airport scenery folder; nothing outside it is read
 * @param lightTable X-Plane's own table of lights, which says what each lamp named here does
 */
export async function loadHangarScene(
  sceneryRoot: string,
  lightTable: LightTable
): Promise<HangarScene | null> {
  const agpPath = path.join(sceneryRoot, HANGAR_AGP);
  const agp = await readIfFile(agpPath);
  if (!agp) return null;
  const agpDir = path.dirname(agpPath);
  const { textures, load } = createTextureStore(sceneryRoot, [sceneryRoot], sceneryRoot);
  const structure = emptyModel(textures);
  const door = emptyModel(textures);
  const shell = emptyModel(textures);
  const lights: HangarLight[] = [];
  const parsed = new Map<string, Obj8Model | null>();

  for (const placement of parseAgp(agp.toString('utf-8'))) {
    const name = placement.object;
    // The floor tiles are a picture made to be seen from the air: the preview lays its own
    // floor. The outer shell is kept apart: it would hide the aircraft from a camera that
    // circles outside the walls, so it is shown only to one standing out on the apron.
    if (name.startsWith('lib/') || /_tiles\.obj$/i.test(name)) continue;
    const outer = /_ext\d*\.obj$/i.test(name);
    const objPath = path.resolve(agpDir, name);
    if (!isInside(sceneryRoot, objPath)) continue;
    let obj = parsed.get(name);
    if (obj === undefined) {
      const text = await readIfFile(objPath);
      obj = text ? parseObj8(text.toString('utf-8')) : null;
      if (obj) reportUnread(objPath, obj);
      parsed.set(name, obj);
      await yieldToEventLoop();
    }
    if (!obj) continue;

    const objDir = path.dirname(objPath);
    const surface = await loadSurface(obj.header, objDir, load, textures);
    const lits = await loadLits(obj, objDir, load);
    const drapedSurface = obj.header.draped
      ? await loadSurface(obj.header.draped, objDir, load, textures)
      : surface;
    if (outer) {
      // Seen from the apron, where no normal map shows.
      addParts(shell, obj, placement, pictureOnly(surface), pictureOnly(drapedSurface), lits);
      continue;
    }
    addParts(
      /_door\d*\.obj$/i.test(name) ? door : structure,
      obj,
      placement,
      surface,
      drapedSurface,
      lits
    );

    lights.push(...placedLamps(obj, placement, lightTable));
  }

  if (structure.parts.length === 0) return null;

  const props = emptyModel(textures);
  const propLayout: HangarPropLayout[] = [];
  for (const prop of HANGAR_PROPS) {
    const objPath = path.join(sceneryRoot, prop.object);
    let obj = parsed.get(objPath);
    if (obj === undefined) {
      const text = await readIfFile(objPath);
      obj = text ? parseObj8(text.toString('utf-8')) : null;
      if (obj) reportUnread(objPath, obj);
      parsed.set(objPath, obj);
      await yieldToEventLoop();
    }
    if (!obj) continue;
    const objDir = path.dirname(objPath);
    addParts(
      props,
      obj,
      propPlacement(prop, structure.boundsMin, structure.boundsMax),
      await loadSurface(obj.header, objDir, load, textures),
      obj.header.draped ? await loadSurface(obj.header.draped, objDir, load, textures) : undefined,
      await loadLits(obj, objDir, load)
    );
    propLayout.push({ prop, parts: obj.meshes.length });
  }

  return {
    structure,
    door: door.parts.length > 0 ? door : null,
    props: props.parts.length > 0 ? props : null,
    propLayout,
    shell: shell.parts.length > 0 ? shell : null,
    lights,
  };
}
