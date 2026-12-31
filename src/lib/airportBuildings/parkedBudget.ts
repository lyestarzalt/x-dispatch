/**
 * What is parked on an airport (baggage carts, cars, fuel trucks) runs to millions of
 * triangles at a hub, so the map draws only the places nearest its camera, as many as a set
 * number of triangles allows.
 */
import type { Meters } from '@/types/units';
import type { ScenePoint } from './detailReach';

export interface ParkedModel {
  /** Where it stands, four numbers a place: x, y, z, heading. */
  places: ArrayLike<number>;
  /** Triangles in one of it. */
  trianglesEach: number;
  /** A place further than this from the camera is not drawn. */
  reachM: Meters;
}

/**
 * For each model, which of its places are drawn (their numbers, nearest first): the places
 * within reach of the camera, taken nearest first across all models until the next one would
 * pass `budget` triangles.
 */
export function nearestWithinBudget(
  models: readonly ParkedModel[],
  camera: ScenePoint,
  budget: number
): number[][] {
  const within: { model: number; place: number; awayM: Meters }[] = [];
  models.forEach((model, at) => {
    for (let i = 0; 4 * i + 3 < model.places.length; i++) {
      const awayM = Math.hypot(
        (model.places[4 * i] ?? 0) - camera.x,
        (model.places[4 * i + 1] ?? 0) - camera.y,
        (model.places[4 * i + 2] ?? 0) - camera.z
      );
      if (awayM <= model.reachM) within.push({ model: at, place: i, awayM });
    }
  });
  within.sort((a, b) => a.awayM - b.awayM);
  const chosen: number[][] = models.map(() => []);
  let spent = 0;
  for (const item of within) {
    const cost = models[item.model]?.trianglesEach ?? 0;
    if (spent + cost > budget) break;
    spent += cost;
    chosen[item.model]?.push(item.place);
  }
  return chosen;
}
