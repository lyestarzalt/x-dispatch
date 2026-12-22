import type { AircraftModelTexture, LiveryPaint } from '@/types/aircraftModel';

/**
 * Whether a PNG is grey-scale without alpha (colour type 0, the tenth byte of its header chunk).
 * X-Plane reads such a file in the normal map's place as the gloss level alone.
 */
export function isGreyScalePng(texture: AircraftModelTexture | undefined): boolean {
  return texture?.format === 'png' && texture.data[25] === 0;
}

/**
 * Whether a livery's paint can be laid over a model's textures as they are. A normal map that
 * turns grey-scale, or back, changes what its surface is made of (see `loadSurface`), and a
 * texture the model never found (`missing`) has no surface to go on: the model is then read
 * again with the livery.
 */
export function paintFits(
  textures: Record<string, AircraftModelTexture>,
  paint: LiveryPaint,
  missing: readonly string[] = []
): paint is Extract<LiveryPaint, { reload: false }> {
  if (paint.reload) return false;
  const unfound = new Set(missing);
  return Object.entries(paint.textures).every(
    ([key, texture]) =>
      textures[key] !== undefined &&
      !unfound.has(key) &&
      isGreyScalePng(textures[key]) === isGreyScalePng(texture)
  );
}

/**
 * What each of a model's textures shows with a livery's paint laid over it: the paint's copy where
 * it has one, the model's own elsewhere. No paint gives the model's own throughout.
 */
export function paintedTextures(
  textures: Record<string, AircraftModelTexture>,
  paint: Record<string, AircraftModelTexture> | null
): (key: string) => AircraftModelTexture | undefined {
  return (key) => paint?.[key] ?? textures[key];
}
