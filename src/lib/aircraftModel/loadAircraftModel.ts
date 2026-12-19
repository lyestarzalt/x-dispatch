import * as path from 'path';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import {
  type AcfObject,
  acfObjects,
  isExteriorAcfObject,
  isGlassAcfObject,
} from '@/lib/xplaneServices/launch/acfParser';
import type { AircraftLight, AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import type { Degrees, Meters } from '@/types/units';
import { decodeAircraftLight } from './aircraftLights';
import {
  PREVIEW_TEXTURE_PX,
  createTextureStore,
  isInside,
  layerOf,
  loadLit,
  loadSurface,
  pictureOnly,
  readIfFile,
  reportUnread,
} from './modelFiles';
import { type Obj8Model, type Obj8Pose, parseObj8 } from './obj8';
import { type GearFoot, pitchUp, strutCompressionAtRest } from './stance';

/** The livery entry that stands for "no livery folder" (see `scanLiveries`). */
const DEFAULT_LIVERY = 'Default';

/** A strut pushed in by less than this is left alone: not worth reading its object again. */
const LEAST_COMPRESSION: Meters = 0.001;

/** The pitch X-Plane found the aircraft rests at on its gear (`acf/_the_eqlbm`), nose up. */
export function restingPitch(acf: string): Degrees {
  const pitch = Number(/^P acf\/_the_eqlbm\s+(\S+)/m.exec(acf)?.[1]);
  return Number.isFinite(pitch) ? pitch : 0;
}

/** An object's triangles where the aircraft carries them: moved to its place, then pitched. */
function placed(text: string, offset: [Meters, Meters, Meters], pitch: Degrees, pose?: Obj8Pose) {
  const model = parseObj8(text, pose);
  for (const { positions, normals } of model.meshes) {
    for (let i = 0; i < positions.length; i++) {
      positions[i] = (positions[i] ?? 0) + offset[(i % 3) as 0 | 1 | 2];
    }
    pitchUp(positions, normals, pitch);
  }
  return model;
}

/** An object's lamps where the aircraft carries them, as `placed` does its triangles. */
function lampsOf(
  model: Obj8Model,
  offset: [Meters, Meters, Meters],
  pitch: Degrees
): AircraftLight[] {
  const lamps: AircraftLight[] = [];
  for (const light of model.lights) {
    const lamp = decodeAircraftLight(light);
    if (!lamp) continue;
    const position = lamp.position.map((value, axis) => value + (offset[axis] ?? 0));
    const direction = lamp.direction ? [...lamp.direction] : [];
    pitchUp(position, direction, pitch);
    lamps.push({
      ...lamp,
      position: [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0],
      direction: lamp.direction && [direction[0] ?? 0, direction[1] ?? 0, direction[2] ?? 0],
    });
  }
  return lamps;
}

/** How low each gear's wheel hangs in these objects, and how low everything else does. */
function feetOf(models: Obj8Model[]): { feet: GearFoot[]; bodyLowestY: Meters | null } {
  const feet = new Map<number, GearFoot>();
  let bodyLowestY = Infinity;
  for (const model of models) {
    for (const { positions, gearRanges } of model.meshes) {
      let corner = 0;
      for (const range of [...gearRanges, { gear: -1, start: positions.length / 3, end: 0 }]) {
        for (; corner < range.start; corner++) {
          bodyLowestY = Math.min(bodyLowestY, positions[corner * 3 + 1] ?? Infinity);
        }
        if (range.gear < 0) break;
        const foot = feet.get(range.gear) ?? { gear: range.gear, lowestY: Infinity, travel: 0 };
        for (; corner < range.end; corner++) {
          foot.lowestY = Math.min(foot.lowestY, positions[corner * 3 + 1] ?? Infinity);
        }
        foot.travel = Math.max(foot.travel, model.gearTravel[range.gear] ?? 0);
        feet.set(range.gear, foot);
      }
    }
  }
  return {
    feet: [...feet.values()],
    bodyLowestY: Number.isFinite(bodyLowestY) ? bodyLowestY : null,
  };
}

/**
 * The exterior of an aircraft as X-Plane draws it parked: the objects its `.acf` attaches, gear
 * down, with the chosen livery's textures, at the pitch it rests at and with each strut pushed
 * in until every wheel is on the same floor (see `strutCompressionAtRest`), and the lamps its
 * objects declare (see `decodeAircraftLight`). Null when the aircraft has no exterior object to show
 * (older aircraft drawn from Plane Maker's own shapes, or parts drawn by a plugin).
 *
 * @param acfPath absolute path of the `.acf`
 * @param liveryName folder name under `liveries/`, or `Default`
 * @param aircraftRoot X-Plane's `Aircraft` folder; nothing outside it is read
 */
export async function loadAircraftModel(
  acfPath: string,
  liveryName: string,
  aircraftRoot: string,
  maxTexturePx: number = PREVIEW_TEXTURE_PX
): Promise<AircraftModel | null> {
  if (!isInside(aircraftRoot, acfPath) || path.extname(acfPath).toLowerCase() !== '.acf') {
    return null;
  }
  const acfDir = path.dirname(path.resolve(acfPath));
  const acf = await readIfFile(acfPath);
  if (!acf) return null;

  const textureRoots = [acfDir];
  if (liveryName && liveryName !== DEFAULT_LIVERY && path.basename(liveryName) === liveryName) {
    textureRoots.unshift(path.join(acfDir, 'liveries', liveryName));
  }

  const parts: AircraftModelPart[] = [];
  const { textures, load: loadTexture } = createTextureStore(
    acfDir,
    textureRoots,
    aircraftRoot,
    maxTexturePx
  );

  const boundsMin: [number, number, number] = [Infinity, Infinity, Infinity];
  const boundsMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangleCount = 0;

  const acfText = acf.toString('utf-8');
  const pitch = restingPitch(acfText);
  const read: { object: AcfObject; objPath: string; text: string; model: Obj8Model }[] = [];
  for (const object of acfObjects(acfText).filter(isExteriorAcfObject)) {
    const objPath = path.resolve(acfDir, 'objects', object.file);
    if (!isInside(aircraftRoot, objPath)) continue;
    const text = (await readIfFile(objPath))?.toString('utf-8');
    if (!text) continue;
    read.push({ object, objPath, text, model: placed(text, object.offset, pitch) });
    await yieldToEventLoop();
  }

  // Standing on its gear: the objects with a strut are read again with it pushed in.
  const { feet, bodyLowestY } = feetOf(read.map((each) => each.model));
  const strutCompression = strutCompressionAtRest(feet, bodyLowestY, pitch);
  if (strutCompression.some((given) => given > LEAST_COMPRESSION)) {
    for (const each of read) {
      if (!each.model.meshes.some((mesh) => mesh.gearRanges.length > 0)) continue;
      each.model = placed(each.text, each.object.offset, pitch, { strutCompression });
      await yieldToEventLoop();
    }
  }

  const lights: AircraftLight[] = [];
  for (const { object, objPath, model } of read) {
    lights.push(...lampsOf(model, object.offset, pitch));
    const { header, meshes } = model;
    if (meshes.length === 0) continue;

    const objDir = path.dirname(objPath);
    // Glass keeps its tint texture (alpha is how much tint covers the cabin); its surface is flat.
    const glass = header.glass || isGlassAcfObject(object);
    reportUnread(objPath, model);
    const own = await loadSurface(header, objDir, loadTexture);
    const surface = glass ? pictureOnly(own) : own;
    for (const mesh of meshes) {
      const { positions, normals, uvs, doubleSided } = mesh;
      for (let i = 0; i < positions.length; i++) {
        const axis = (i % 3) as 0 | 1 | 2;
        const value = positions[i] ?? 0;
        if (value < boundsMin[axis]) boundsMin[axis] = value;
        if (value > boundsMax[axis]) boundsMax[axis] = value;
      }
      triangleCount += positions.length / 9;
      parts.push({
        positions,
        normals,
        uvs,
        doubleSided,
        glass,
        ...surface,
        layer: layerOf(mesh),
        blend: mesh.blend,
        lit: glass ? undefined : await loadLit(header, mesh, objDir, loadTexture),
      });
    }
  }

  if (parts.length === 0) return null;
  return { parts, lights, textures, boundsMin, boundsMax, triangleCount };
}
