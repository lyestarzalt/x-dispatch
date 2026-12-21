import { type Material, type Object3D, Texture } from 'three';
import type { Milliseconds } from '@/types/units';

/**
 * Every texture the scene's surfaces use, once each. A texture goes to the graphics card the first
 * time a surface using it is drawn, and a large one holds that frame up: sent ahead, in the dark,
 * no shot of a film stops on it.
 */
export function sceneTextures(root: Object3D): Texture[] {
  const found = new Set<Texture>();
  root.traverse((object) => {
    const material = (object as { material?: Material | Material[] }).material;
    if (!material) return;
    for (const each of Array.isArray(material) ? material : [material]) {
      for (const value of Object.values(each)) {
        if (value instanceof Texture) found.add(value);
      }
    }
  });
  return [...found];
}

/**
 * Sends textures from `from` on until `budgetMs` has passed, and says where to go on from next
 * frame: a slice a frame, so the window keeps drawing while they go.
 */
export function sendSome(
  textures: readonly Texture[],
  from: number,
  send: (texture: Texture) => void,
  budgetMs: Milliseconds,
  now: () => number = () => performance.now()
): number {
  const until = now() + budgetMs;
  let next = from;
  while (next < textures.length) {
    const texture = textures[next];
    if (texture) send(texture);
    next += 1;
    if (now() >= until) break;
  }
  return next;
}
