import * as fs from 'fs';
import * as path from 'path';
import { yieldToEventLoop } from '@/lib/utils/yieldToEventLoop';
import {
  acfObjects,
  isExteriorAcfObject,
  isGlassAcfObject,
} from '@/lib/xplaneServices/launch/acfParser';
import type { AircraftModel, AircraftModelPart, AircraftModelTexture } from '@/types/aircraftModel';
import { trimDdsToSize } from './dds';
import { parseObj8 } from './obj8';

/** Long side of a preview texture in pixels: sharp at the size the preview is shown, a quarter of a 4096 livery. */
const MAX_TEXTURE_PX = 2048;

/** The livery entry that stands for "no livery folder" (see `scanLiveries`). */
const DEFAULT_LIVERY = 'Default';

function isInside(root: string, file: string): boolean {
  return path.resolve(file).startsWith(path.resolve(root) + path.sep);
}

async function readIfFile(file: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(file);
  } catch {
    return null;
  }
}

/**
 * A texture named in an OBJ. The livery's copy wins over the aircraft's, and `.dds` over `.png`,
 * as in X-Plane.
 */
async function readTexture(
  roots: string[],
  relativeStem: string,
  aircraftRoot: string
): Promise<AircraftModelTexture | null> {
  for (const root of roots) {
    for (const format of ['dds', 'png'] as const) {
      const file = path.join(root, `${relativeStem}.${format}`);
      if (!isInside(aircraftRoot, file)) continue;
      const data = await readIfFile(file);
      if (!data) continue;
      return { format, data: format === 'dds' ? trimDdsToSize(data, MAX_TEXTURE_PX) : data };
    }
  }
  return null;
}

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
  const textures: Record<string, AircraftModelTexture> = {};
  const missing = new Set<string>();
  const loadTexture = async (objDir: string, name: string | null): Promise<string | null> => {
    if (!name) return null;
    const stem = path
      .relative(acfDir, path.resolve(objDir, name.replace(/\\/g, '/')))
      .replace(/\.(png|dds)$/i, '');
    if (textures[stem]) return stem;
    if (missing.has(stem)) return null;
    const texture = await readTexture(textureRoots, stem, aircraftRoot);
    if (!texture) {
      missing.add(stem);
      return null;
    }
    textures[stem] = texture;
    return stem;
  };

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
