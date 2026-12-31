/**
 * The scenes of airports left behind are kept in memory for a while, so going back to one
 * does not build it again. A hub's scene is some 200 MB, so what is kept has a budget: the
 * most recently seen first, until the next would go over.
 */
import type { AirportScene } from './loadAirportScene';

/** The most memory the scenes of airports no longer on screen may hold. */
export const KEPT_SCENES_BYTES = 300 * 1024 * 1024;
/** The most such airports, however small. */
export const KEPT_SCENES_MOST = 3;

/** How much memory a scene's triangles and textures take. */
export function sceneBytes(scene: AirportScene | null): number {
  if (!scene) return 0;
  let bytes = 0;
  const pieces = [...scene.walls, ...scene.objects.flatMap((object) => object.pieces)];
  for (const piece of pieces) {
    bytes += piece.positions.byteLength + piece.normals.byteLength + piece.uvs.byteLength;
    bytes += piece.indices.byteLength + (piece.anchors?.byteLength ?? 0);
  }
  for (const object of scene.objects) {
    bytes += object.places.byteLength + object.anchors.byteLength + object.lamps.byteLength;
  }
  for (const texture of Object.values(scene.textures)) bytes += texture.data.byteLength;
  return bytes;
}

export interface KeptScene {
  icao: string;
  bytes: number;
  /** When it was last on screen; a larger number is more recent. */
  seenAt: number;
}

/**
 * Which kept scenes to let go: all but the most recently seen that fit the budget together.
 * `shown` is the airport on screen, which is never let go and does not count.
 */
export function scenesToForget(
  kept: readonly KeptScene[],
  shown: string | null,
  budgetBytes: number = KEPT_SCENES_BYTES,
  most: number = KEPT_SCENES_MOST
): string[] {
  const others = kept.filter((scene) => scene.icao !== shown).sort((a, b) => b.seenAt - a.seenAt);
  const forget: string[] = [];
  let held = 0;
  let count = 0;
  for (const scene of others) {
    if (forget.length === 0 && count < most && held + scene.bytes <= budgetBytes) {
      held += scene.bytes;
      count++;
    } else {
      forget.push(scene.icao);
    }
  }
  return forget;
}
