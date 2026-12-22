import * as fs from 'fs';
import * as path from 'path';
import { Matrix4 } from 'three';
import { toRadians } from '@/lib/utils/geomath/sphere';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import {
  type AcfObject,
  acfObjects,
  isExteriorAcfObject,
  isGlassAcfObject,
  isInteriorAcfObject,
} from '@/lib/xplaneServices/launch/acfParser';
import type {
  AircraftLight,
  AircraftModel,
  AircraftModelPart,
  AircraftModelTexture,
  AircraftMovingPart,
  LiveryPaint,
} from '@/types/aircraftModel';
import type { Degrees, Meters } from '@/types/units';
import { decodeAircraftLights } from './aircraftLights';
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
import { controlOf, controlsOf } from './movingParts';
import { type Obj8Model, type Obj8Pose, parseObj8 } from './obj8';
import { type GearFoot, acfPoint, pitchUp, strutCompressionAtRest } from './stance';

/** The livery entry that stands for "no livery folder" (see `scanLiveries`). */
const DEFAULT_LIVERY = 'Default';

/** A livery's own folder; null for the aircraft's own paint or a name that is not one folder. */
function liveryFolder(acfDir: string, liveryName: string): string | null {
  return liveryName && liveryName !== DEFAULT_LIVERY && path.basename(liveryName) === liveryName
    ? path.join(acfDir, 'liveries', liveryName)
    : null;
}

/** Whether a livery folder holds an object file anywhere in it. */
async function hasObjects(folder: string | null): Promise<boolean> {
  if (!folder) return false;
  const files = await fs.promises.readdir(folder, { recursive: true }).catch(() => []);
  return files.some((file) => file.toLowerCase().endsWith('.obj'));
}

/** Whether a folder has its own copy of a texture, by its name without the extension. */
async function paints(folder: string | null, stem: string, guardRoot: string): Promise<boolean> {
  if (!folder) return false;
  for (const format of ['dds', 'png']) {
    const file = path.join(folder, `${stem}.${format}`);
    if (!isInside(guardRoot, file)) continue;
    if (
      await fs.promises.stat(file).then(
        (stat) => stat.isFile(),
        () => false
      )
    )
      return true;
  }
  return false;
}

/**
 * The textures that change from one livery to another, to lay over a model read with the first
 * (see `LiveryPaint`). Only a texture one of the two paints is read; the rest stay as they are.
 *
 * @param stems the model's texture keys (`AircraftModel.textures`)
 * @returns null for an aircraft outside `aircraftRoot`
 */
export async function loadLiveryPaint(
  acfPath: string,
  fromLivery: string,
  toLivery: string,
  stems: string[],
  aircraftRoot: string,
  maxTexturePx: number = PREVIEW_TEXTURE_PX
): Promise<LiveryPaint | null> {
  if (!isInside(aircraftRoot, acfPath) || path.extname(acfPath).toLowerCase() !== '.acf') {
    return null;
  }
  const acfDir = path.dirname(path.resolve(acfPath));
  const from = liveryFolder(acfDir, fromLivery);
  const to = liveryFolder(acfDir, toLivery);
  if ((await hasObjects(from)) || (await hasObjects(to))) return { reload: true };
  const { textures, load } = createTextureStore(
    acfDir,
    to ? [to, acfDir] : [acfDir],
    aircraftRoot,
    maxTexturePx
  );
  const changed: Record<string, AircraftModelTexture> = {};
  for (const stem of stems) {
    if (!(await paints(from, stem, aircraftRoot)) && !(await paints(to, stem, aircraftRoot))) {
      continue;
    }
    const key = await load(acfDir, stem);
    const texture = key ? textures[key] : undefined;
    // The old livery's own texture, with nothing in its place: its surface goes, so the model
    // is read again.
    if (!texture) return { reload: true };
    changed[stem] = texture;
  }
  return { reload: false, textures: changed };
}

/** A strut pushed in by less than this is left alone: not worth reading its object again. */
const LEAST_COMPRESSION: Meters = 0.001;

/** The pitch X-Plane found the aircraft rests at on its gear (`acf/_the_eqlbm`), nose up. */
export function restingPitch(acf: string): Degrees {
  const pitch = Number(/^P acf\/_the_eqlbm\s+(\S+)/m.exec(acf)?.[1]);
  return Number.isFinite(pitch) ? pitch : 0;
}

/**
 * The pilot's eye point (`acf/_pe_xyz`, feet from the reference point: right, up, aft) where the
 * resting aircraft has it; null when the file states none.
 */
export function pilotEye(acf: string, pitch: Degrees): [Meters, Meters, Meters] | null {
  const at = [0, 1, 2].map((axis) =>
    Number(new RegExp(`^P acf/_pe_xyz/${axis}\\s+(\\S+)`, 'm').exec(acf)?.[1])
  );
  const [right, up, aft] = at;
  if (right === undefined || up === undefined || aft === undefined) return null;
  if (!at.every(Number.isFinite)) return null;
  return acfPoint([right, up, aft], pitch);
}

/** An object's triangles where the aircraft carries them: moved to its place, then pitched. */
function placed(text: string, offset: [Meters, Meters, Meters], pitch: Degrees, pose?: Obj8Pose) {
  const model = parseObj8(text, { ...pose, moving: (dataref) => controlOf(dataref) !== null });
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
  for (const lamp of decodeAircraftLights(model.lights)) {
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
 * objects declare (see `decodeAircraftLights`). Null when the aircraft has no exterior object to show
 * (older aircraft drawn from Plane Maker's own shapes, or parts drawn by a plugin).
 *
 * @param acfPath absolute path of the `.acf`
 * @param liveryName folder name under `liveries/`, or `Default`
 * @param aircraftRoot X-Plane's `Aircraft` folder; nothing outside it is read
 * @param side `interior` gives the cockpit and cabin instead, placed as the exterior is, to be
 *   drawn inside it
 */
export async function loadAircraftModel(
  acfPath: string,
  liveryName: string,
  aircraftRoot: string,
  maxTexturePx: number = PREVIEW_TEXTURE_PX,
  side: 'exterior' | 'interior' = 'exterior'
): Promise<AircraftModel | null> {
  if (!isInside(aircraftRoot, acfPath) || path.extname(acfPath).toLowerCase() !== '.acf') {
    return null;
  }
  const acfDir = path.dirname(path.resolve(acfPath));
  const acf = await readIfFile(acfPath);
  if (!acf) return null;

  const livery = liveryFolder(acfDir, liveryName);
  const textureRoots = livery ? [livery, acfDir] : [acfDir];

  const parts: AircraftModelPart[] = [];
  const {
    textures,
    load: loadTexture,
    missing,
  } = createTextureStore(acfDir, textureRoots, aircraftRoot, maxTexturePx);

  const boundsMin: [number, number, number] = [Infinity, Infinity, Infinity];
  const boundsMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangleCount = 0;

  const acfText = acf.toString('utf-8');
  const pitch = restingPitch(acfText);
  const read: { object: AcfObject; objPath: string; text: string; model: Obj8Model }[] = [];
  for (const object of acfObjects(acfText).filter(
    side === 'interior' ? isInteriorAcfObject : isExteriorAcfObject
  )) {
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
  const moving: AircraftMovingPart[] = [];
  for (const { object, objPath, model } of read) {
    // The object's moving parts take their places in the aircraft's one list.
    const firstPart = moving.length;
    const frame = new Matrix4()
      .makeRotationX(toRadians(pitch))
      .multiply(new Matrix4().makeTranslation(...object.offset))
      .toArray();
    for (const { chain, rest } of model.parts) {
      moving.push({ chain, rest, frame, controls: controlsOf(chain) });
    }
    for (const lamp of lampsOf(model, object.offset, pitch)) {
      lights.push(lamp.part === undefined ? lamp : { ...lamp, part: lamp.part + firstPart });
    }
    const { header, meshes } = model;
    if (meshes.length === 0) continue;

    const objDir = path.dirname(objPath);
    // Glass keeps its tint texture (alpha is how much tint covers the cabin); its surface is flat.
    const glass = header.glass || isGlassAcfObject(object);
    reportUnread(objPath, model);
    const own = await loadSurface(header, objDir, loadTexture, textures);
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
        ranges: mesh.partRanges.map((range) => ({ ...range, part: range.part + firstPart })),
        lit: glass ? undefined : await loadLit(header, mesh, objDir, loadTexture),
        hiddenBy: object.hideDataref,
      });
    }
  }

  if (parts.length === 0) return null;
  return {
    parts,
    lights,
    moving,
    textures,
    boundsMin,
    boundsMax,
    triangleCount,
    pilotEye: pilotEye(acfText, pitch) ?? undefined,
    restPitch: pitch,
    missingTextures: [...missing],
  };
}
