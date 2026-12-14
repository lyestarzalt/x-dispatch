import * as path from 'path';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import {
  acfObjects,
  isExteriorAcfObject,
  isGlassAcfObject,
} from '@/lib/xplaneServices/launch/acfParser';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import { createTextureStore, isInside, readIfFile } from './modelFiles';
import { parseObj8 } from './obj8';

/** The livery entry that stands for "no livery folder" (see `scanLiveries`). */
const DEFAULT_LIVERY = 'Default';

/**
 * The exterior of an aircraft as X-Plane draws it parked: the objects its `.acf` attaches, gear
 * down, with the chosen livery's textures. Null when the aircraft has no exterior object to show
 * (older aircraft drawn from Plane Maker's own shapes, or parts drawn by a plugin).
 *
 * @param acfPath absolute path of the `.acf`
 * @param liveryName folder name under `liveries/`, or `Default`
 * @param aircraftRoot X-Plane's `Aircraft` folder; nothing outside it is read
 */
export async function loadAircraftModel(
  acfPath: string,
  liveryName: string,
  aircraftRoot: string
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
  const { textures, load: loadTexture } = createTextureStore(acfDir, textureRoots, aircraftRoot);

  const boundsMin: [number, number, number] = [Infinity, Infinity, Infinity];
  const boundsMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangleCount = 0;

  for (const object of acfObjects(acf.toString('utf-8')).filter(isExteriorAcfObject)) {
    const objPath = path.resolve(acfDir, 'objects', object.file);
    if (!isInside(aircraftRoot, objPath)) continue;
    const text = await readIfFile(objPath);
    if (!text) continue;
    const { header, meshes } = parseObj8(text.toString('utf-8'));
    await yieldToEventLoop();
    if (meshes.length === 0) continue;

    const objDir = path.dirname(objPath);
    // Glass keeps its tint texture (alpha is how much tint covers the cabin); its surface is flat.
    const glass = header.glass || isGlassAcfObject(object);
    const texture = await loadTexture(objDir, header.texture);
    const normalMap = glass ? null : await loadTexture(objDir, header.normal);
    for (const mesh of meshes) {
      const { positions } = mesh;
      for (let i = 0; i < positions.length; i++) {
        const axis = (i % 3) as 0 | 1 | 2;
        const value = (positions[i] ?? 0) + object.offset[axis];
        positions[i] = value;
        if (value < boundsMin[axis]) boundsMin[axis] = value;
        if (value > boundsMax[axis]) boundsMax[axis] = value;
      }
      triangleCount += positions.length / 9;
      parts.push({
        ...mesh,
        glass,
        texture,
        normalMap,
        normalMetalness: header.normalMetalness,
      });
    }
  }

  if (parts.length === 0) return null;
  return { parts, textures, boundsMin, boundsMax, triangleCount };
}
