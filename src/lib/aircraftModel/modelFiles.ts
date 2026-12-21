import * as fs from 'fs';
import * as path from 'path';
import type {
  AircraftModelPart,
  AircraftModelTexture,
  PartSurface,
  TextureChannel,
} from '@/types/aircraftModel';
import { trimDdsToSize } from './dds';
import { LIGHT_TABLE_FILE, type LightTable, parseLightTable } from './lightTable';
import type { Obj8Channel, Obj8Header, Obj8Mesh, Obj8Model, Obj8Surface } from './obj8';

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
/**
 * Whether a PNG is grey-scale without alpha (colour type 0, the tenth byte of its header chunk).
 * X-Plane reads such a file in the normal map's place as the gloss level alone.
 */
export function isGreyScalePng(texture: AircraftModelTexture | undefined): boolean {
  return texture?.format === 'png' && texture.data[25] === 0;
}

/**
 * An object's surface with its files loaded: what a part of the model carries. A grey-scale
 * normal map gives no normals and no metalness, only gloss in its one channel.
 */
export async function loadSurface(
  surface: Obj8Surface,
  objDir: string,
  load: TextureStore['load'],
  textures: TextureStore['textures']
): Promise<PartSurface> {
  const texture = await load(objDir, surface.texture);
  const normalMap = await load(objDir, surface.normal);
  if (normalMap && isGreyScalePng(textures[normalMap])) {
    return {
      texture,
      normalMap: null,
      gloss: { texture: normalMap, channel: 'r' },
      metalness: null,
    };
  }
  const channel = async (from: Obj8Channel | null): Promise<TextureChannel | null> => {
    const texture = from ? await load(objDir, from.file) : null;
    return from && texture ? { texture, channel: from.channel } : null;
  };
  return {
    texture,
    normalMap,
    gloss: await channel(surface.gloss),
    metalness: await channel(surface.metalness),
  };
}

/** A surface drawn with its picture alone: far scenery, glass. */
export function pictureOnly(surface: PartSurface): PartSurface {
  return { texture: surface.texture, normalMap: null, gloss: null, metalness: null };
}

/** The layer a mesh is drawn in (see `AircraftModelPart.layer`); undefined for the ordinary one. */
export function layerOf(mesh: Pick<Obj8Mesh, 'draped' | 'polygonOffset'>): number | undefined {
  if (mesh.draped) return -1;
  return mesh.polygonOffset > 0 ? mesh.polygonOffset : undefined;
}

/**
 * The night texture of a mesh, loaded (see `AircraftModelPart.lit`). Undefined where the object
 * has none, where a dataref holds it off, or where nothing says how bright it is: the
 * specification gives no luminance for a night texture that states none, so none is made up.
 */
export async function loadLit(
  header: Obj8Header,
  mesh: Pick<Obj8Mesh, 'lightLevel' | 'draped'>,
  objDir: string,
  load: TextureStore['load']
): Promise<AircraftModelPart['lit']> {
  const nits = mesh.lightLevel?.nits ?? header.lit?.nits ?? null;
  if (!header.lit || mesh.draped || nits === null || nits <= 0) return undefined;
  if (mesh.lightLevel?.ratio === 0) return undefined;
  const texture = await load(objDir, header.lit.file);
  return texture ? { texture, nits, level: mesh.lightLevel?.ratio ?? null } : undefined;
}

/** The night texture of each of an object's meshes, in their order. */
export function loadLits(
  obj: Obj8Model,
  objDir: string,
  load: TextureStore['load']
): Promise<AircraftModelPart['lit'][]> {
  return Promise.all(obj.meshes.map((mesh) => loadLit(obj.header, mesh, objDir, load)));
}

const reported = new Set<string>();
const unreported: { directive: string; objPath: string }[] = [];
/**
 * Notes the directives an object uses that the reader has never heard of: a newer X-Plane than
 * the reader knows, or a misspelling X-Plane ignores too. Each is kept once, with the first
 * object it was met in, until `takeUnread` hands it over.
 */
export function reportUnread(objPath: string, model: Obj8Model): void {
  for (const directive of model.unread) {
    if (reported.has(directive)) continue;
    reported.add(directive);
    unreported.push({ directive, objPath });
  }
}

/** The directives noted since the last call, for the caller to log. */
export function takeUnread(): { directive: string; objPath: string }[] {
  return unreported.splice(0);
}

export async function readLightTable(xplanePath: string): Promise<LightTable> {
  const text = await readIfFile(path.join(xplanePath, 'Resources', LIGHT_TABLE_FILE));
  return parseLightTable(text?.toString('utf-8') ?? '');
}
