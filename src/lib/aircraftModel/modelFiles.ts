import * as fs from 'fs';
import * as path from 'path';
import type { AircraftModelTexture } from '@/types/aircraftModel';
import { trimDdsToSize } from './dds';
import { LIGHT_TABLE_FILE, type LightTable, parseLightTable } from './lightTable';

/** Long side of a preview texture in pixels: sharp at the size the preview is shown, a quarter of a 4096 livery. */
export const PREVIEW_TEXTURE_PX = 2048;
/** Long side of a texture in high detail: a 4096 livery whole, four times the graphics memory. */
export const FULL_TEXTURE_PX = 4096;

export function isInside(root: string, file: string): boolean {
  return path.resolve(file).startsWith(path.resolve(root) + path.sep);
}

export async function readIfFile(file: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(file);
  } catch {
    return null;
  }
}

export interface TextureStore {
  /** Every texture loaded so far, keyed by its path without extension, relative to `baseDir`. */
  textures: Record<string, AircraftModelTexture>;
  /** Loads the texture an OBJ in `objDir` names; gives its key, or null when there is no file. */
  load: (objDir: string, name: string | null) => Promise<string | null>;
}

/**
 * Reads the textures OBJ files name, each once. A texture is looked for under each of `roots` in
 * turn (a livery folder before the aircraft's own), `.dds` before `.png` as in X-Plane, and never
 * outside `guardRoot`. A DDS is cut down to `maxPx` on its long side.
 */
export function createTextureStore(
  baseDir: string,
  roots: string[],
  guardRoot: string,
  maxPx: number = PREVIEW_TEXTURE_PX
): TextureStore {
  const textures: Record<string, AircraftModelTexture> = {};
  const missing = new Set<string>();
  const read = async (stem: string): Promise<AircraftModelTexture | null> => {
    for (const root of roots) {
      for (const format of ['dds', 'png'] as const) {
        const file = path.join(root, `${stem}.${format}`);
        if (!isInside(guardRoot, file)) continue;
        const data = await readIfFile(file);
        if (!data) continue;
        return { format, data: format === 'dds' ? trimDdsToSize(data, maxPx) : data };
      }
    }
    return null;
  };
  const load = async (objDir: string, name: string | null): Promise<string | null> => {
    if (!name) return null;
    const stem = path
      .relative(baseDir, path.resolve(objDir, name.replace(/\\/g, '/')))
      .replace(/\.(png|dds)$/i, '');
    if (textures[stem]) return stem;
    if (missing.has(stem)) return null;
    const texture = await read(stem);
    if (!texture) {
      missing.add(stem);
      return null;
    }
    textures[stem] = texture;
    return stem;
  };
  return { textures, load };
}

/**
 * X-Plane's table of lights, read from the installation; one with nothing in it when the file
 * is not there, so every lamp then resolves to none.
 */
export async function readLightTable(xplanePath: string): Promise<LightTable> {
  const text = await readIfFile(path.join(xplanePath, 'Resources', LIGHT_TABLE_FILE));
  return parseLightTable(text?.toString('utf-8') ?? '');
}
