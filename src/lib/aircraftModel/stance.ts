import { toRadians } from '@/lib/utils/geomath/sphere';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import type { AcfPoint } from '@/types/aircraft';
import type { Degrees, Meters } from '@/types/units';

/** One landing gear as modelled: how low its wheel hangs, and how far its strut can give. */
export interface GearFoot {
  /** X-Plane's number for the gear. */
  gear: number;
  /** Height of the wheel's lowest point with the strut fully out and the aircraft pitched. */
  lowestY: Meters;
  /** The most the model's strut compresses. */
  travel: Meters;
}

/**
 * How far each strut is pushed in with the aircraft standing on a level floor at its resting
 * pitch. The gear that reaches least far down stands on the floor with its strut out, and the
 * others give until their wheels are on the same floor, as far as their travel allows. The
 * floor is never raised into a wheel that cannot give, nor into the airframe (`bodyLowestY`).
 *
 * X-Plane's own resting height (`acf/_h_eqlbm`) is not used: which point of the aircraft it
 * measures is not established, so the struts stand a little longer here than in the simulator.
 *
 * @returns compression by gear number; gears not named get none
 */
export function strutCompressionAtRest(
  feet: GearFoot[],
  bodyLowestY: Meters | null,
  pitch: Degrees
): Meters[] {
  if (feet.length === 0) return [];
  // A strut gives along the aircraft's own vertical, which the pitch tilts.
  const lift = Math.cos(toRadians(pitch));
  const highestFoot = Math.max(...feet.map((foot) => foot.lowestY));
  const deepestFloor = Math.min(
    bodyLowestY ?? Infinity,
    ...feet.map((foot) => foot.lowestY + foot.travel * lift)
  );
  const floor = Math.min(highestFoot, deepestFloor);
  const compression: Meters[] = [];
  for (const foot of feet) {
    const given = Math.max(0, Math.min(foot.travel, (floor - foot.lowestY) / lift));
    compression[foot.gear] = Math.max(compression[foot.gear] ?? 0, given);
  }
  return Array.from(compression, (value) => value ?? 0);
}

/**
 * Pitches points and their normals nose-up about the aircraft's lateral axis, in place. The
 * nose points along negative z, so a positive pitch raises it.
 */
export function pitchUp(
  positions: Float32Array | number[],
  normals: Float32Array | number[],
  pitch: Degrees
): void {
  if (pitch === 0) return;
  const cos = Math.cos(toRadians(pitch));
  const sin = Math.sin(toRadians(pitch));
  for (const values of [positions, normals]) {
    for (let i = 0; i + 2 < values.length; i += 3) {
      const y = values[i + 1] ?? 0;
      const z = values[i + 2] ?? 0;
      values[i + 1] = y * cos - z * sin;
      values[i + 2] = y * sin + z * cos;
    }
  }
}

/**
 * A point the aircraft file gives (feet right, up and aft of its reference point) where it lies
 * in the model, which is in metres and pitched to the attitude the aircraft rests at.
 */
export function acfPoint(point: AcfPoint, pitch: Degrees): [Meters, Meters, Meters] {
  const position = point.map((feet) => feet * METERS_PER_FOOT);
  pitchUp(position, [], pitch);
  return [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
}
