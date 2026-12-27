/**
 * The pool of light a lamp lays on the ground, from where the lamp is and how its beam points:
 * the map draws one soft disc per lamp in place of lighting every surface from every lamp,
 * which thousands of apron lamps would make far too slow.
 */
import { clamp } from '@/lib/utils/math';
import type { Meters } from '@/types/units';

/** How many numbers a scene object holds for each of its lamps (`SceneObject.lamps`). */
export const LAMP_NUMBERS = 10;

export interface LightPool {
  /** The pool's centre from the point under the lamp, east and south. */
  east: Meters;
  south: Meters;
  radius: Meters;
}

/** A lamp nearer the ground than this lights nothing a map shows. */
const MIN_LAMP_HEIGHT_M: Meters = 2;
/** A beam flatter than this (the share of it that goes down) never reaches the ground nearby. */
const MIN_DOWNWARD = 0.2;
/** A pool is never thrown further from its mast than this many times the lamp's height. */
const MAX_REACH = 3;
const MIN_RADIUS_M: Meters = 3;
const MAX_RADIUS_M: Meters = 60;
/** A lamp that shines all round lights the ground this many times its height across. */
const ALL_ROUND_SPREAD = 2;

/**
 * `beam` is the unit vector the lamp points along (x east, y up, z south) and `coneCos` the
 * cosine of its beam's half angle, 0 for a lamp that shines all round. Null when the lamp
 * lights no ground: too low, or aimed level or up.
 */
export function lightPool(
  heightM: Meters,
  beam: readonly [number, number, number],
  coneCos: number
): LightPool | null {
  if (heightM < MIN_LAMP_HEIGHT_M) return null;
  if (coneCos <= 0) {
    return {
      east: 0,
      south: 0,
      radius: clamp(heightM * ALL_ROUND_SPREAD, MIN_RADIUS_M, MAX_RADIUS_M),
    };
  }
  const down = -beam[1];
  if (down < MIN_DOWNWARD) return null;
  // How far along the beam the ground is.
  const along = heightM / down;
  const reach = Math.hypot(beam[0], beam[2]) * along;
  const held = reach > heightM * MAX_REACH ? (heightM * MAX_REACH) / reach : 1;
  return {
    east: beam[0] * along * held,
    south: beam[2] * along * held,
    radius: clamp(
      along * Math.tan(Math.acos(Math.min(coneCos, 0.999))),
      MIN_RADIUS_M,
      MAX_RADIUS_M
    ),
  };
}
