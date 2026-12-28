/**
 * X-Plane's own ground textures, made small for the map: the picture each pavement (and each
 * soft surface) is drawn with in the sim, read from the pavement file that names it.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { type DdsPixels, ddsPixels } from '@/lib/aircraftModel/dds';
import { parsePavement } from '@/lib/aircraftModel/loadApronScenery';
import { SURFACE_TEXTURE_NAMES } from '@/lib/airports/surface';

const PAVEMENT_DIR = path.join(
  'Resources',
  'default scenery',
  'sim objects',
  'apt_pavement',
  'pavement'
);
/** The long side a texture is cut down to: 64 KB of pixels each. */
export const SURFACE_TEXTURE_PX = 128;

const RUNWAY_SUFFIX = '_rwy';

/**
 * The pavement file of a texture name: the taxiway one (`asphalt_2b` has its own, grass is
 * `twy_grass_1`), or the runway one for a name ending `_rwy`.
 */
export function surfacePavementFile(name: string): string | null {
  if (!SURFACE_TEXTURE_NAMES.includes(name)) return null;
  if (name.endsWith(RUNWAY_SUFFIX)) return `rwy_${name.slice(0, -RUNWAY_SUFFIX.length)}.pol`;
  return name === 'grass' ? 'twy_grass_1.pol' : `twy_${name}.pol`;
}

/**
 * A surface texture's pixels; null for an unknown name, an X-Plane folder without the file, or
 * a texture that is not a DDS the reader knows.
 */
export async function loadSurfaceTexture(
  xplanePath: string,
  name: string
): Promise<DdsPixels | null> {
  const file = surfacePavementFile(name);
  if (!file) return null;
  const dir = path.join(xplanePath, PAVEMENT_DIR);
  try {
    const pavement = parsePavement(await fs.readFile(path.join(dir, file), 'latin1'));
    if (!pavement) return null;
    // A pavement names a PNG; X-Plane ships the DDS beside where that would be.
    const texture = path.join(dir, pavement.texture.replace(/\.png$/i, '.dds'));
    return ddsPixels(new Uint8Array(await fs.readFile(texture)), SURFACE_TEXTURE_PX);
  } catch {
    return null;
  }
}
