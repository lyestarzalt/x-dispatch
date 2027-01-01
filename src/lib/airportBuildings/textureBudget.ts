/**
 * Keeps the pictures of one airport's scene within a size. Nearly every airport is far below
 * it (Heathrow 76 MB, an add-on Nice 130 MB, each texture already cut to 1024 px). An add-on
 * whose textures are PNG files, or DDS files saved without smaller copies, is not cut by that
 * and came to 2.86 GB, which took the app down on a 16 GB computer (X-DISPATCH-C6, CC, CB).
 */
import { ddsLongSide, trimDdsToSize } from '@/lib/aircraftModel/dds';
import type { AircraftModelTexture } from '@/types/aircraftModel';

/** The most bytes of textures one airport's scene carries: four times the heaviest one measured. */
export const SCENE_TEXTURE_BYTES = 512 * 1024 * 1024;

export interface TextureCut {
  /** Halvings done on DDS textures. */
  smaller: number;
  /** Textures left out; what they covered is drawn plain. */
  dropped: number;
}

/**
 * Brings `textures` (changed in place) within `budgetBytes`, the largest first: a DDS with
 * smaller copies is halved, anything else is left out, since nothing here can resize it.
 */
export function fitTextures(
  textures: Record<string, AircraftModelTexture>,
  budgetBytes: number = SCENE_TEXTURE_BYTES
): TextureCut {
  const cut: TextureCut = { smaller: 0, dropped: 0 };
  let total = 0;
  for (const texture of Object.values(textures)) total += texture.data.byteLength;

  while (total > budgetBytes) {
    let largestKey: string | null = null;
    for (const [key, texture] of Object.entries(textures)) {
      if (largestKey === null || texture.data.byteLength > textures[largestKey]!.data.byteLength) {
        largestKey = key;
      }
    }
    if (largestKey === null) break;
    const largest = textures[largestKey]!;
    const halved = largest.format === 'dds' ? halvedDds(largest.data) : null;
    if (halved) {
      total -= largest.data.byteLength - halved.byteLength;
      textures[largestKey] = { format: 'dds', data: halved };
      cut.smaller++;
    } else {
      total -= largest.data.byteLength;
      delete textures[largestKey];
      cut.dropped++;
    }
  }
  return cut;
}

/** The DDS at half its size, or null when it has no smaller copy to fall back on. */
function halvedDds(file: Uint8Array): Uint8Array | null {
  const longSide = ddsLongSide(file);
  if (longSide === null || longSide < 2) return null;
  const halved = trimDdsToSize(file, longSide >> 1);
  return halved.byteLength < file.byteLength ? halved : null;
}
