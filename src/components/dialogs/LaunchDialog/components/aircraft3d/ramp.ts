import { type BufferAttribute, Matrix4, Mesh, type Object3D, Vector3 } from 'three';
import type { ParkedShape } from '@/lib/aircraftModel/rampEquipment';
import type { Meters } from '@/types/units';
import type { LightBox } from './hallLight';

/**
 * The ramp: the aircraft parked out on the apron in front of the hangar's open door, the hangar
 * behind its tail. Nothing taxis: the aircraft simply stands there, so an aircraft wider than
 * the door stands there too. The hall's door is at z = -depth / 2 and the apron runs on towards
 * negative z; the aircraft's nose points away from the hangar, as it does inside.
 */

/** Between the tail and the door, at least this much, and more for a larger aircraft. */
const LEAST_GAP: Meters = 8;
const GAP_PER_REACH = 0.3;
/** The light and the sun's shadow reach this far round the aircraft on the ramp. */
const AROUND_AIRCRAFT: Meters = 6;
/** The camera stays this far off the hangar's front wall. */
const WALL_STANDOFF: Meters = 1;

/**
 * Where the aircraft's middle stands along z on the ramp: its tail clear of the door.
 *
 * @param doorDistance from the hall's middle to its door
 * @param length the aircraft's length, nose to tail
 * @param reach its longer side, span or length
 */
export function rampStandZ(doorDistance: Meters, length: Meters, reach: Meters): Meters {
  return -(doorDistance + Math.max(LEAST_GAP, reach * GAP_PER_REACH) + length / 2);
}

/**
 * The box the light is measured in and the sun's shadow kept over, with the aircraft on the
 * ramp: from the back of the hall to just past the nose, as wide as the hall or the wings.
 *
 * @param hall the hall's inner size, centred on the origin
 * @param standZ where the aircraft's middle stands (see `rampStandZ`)
 */
export function rampLightBox(
  hall: { width: Meters; depth: Meters; height: Meters },
  standZ: Meters,
  length: Meters,
  span: Meters
): LightBox {
  const back = hall.depth / 2;
  const front = standZ - length / 2 - AROUND_AIRCRAFT;
  return {
    width: Math.max(hall.width, span + 2 * AROUND_AIRCRAFT),
    height: hall.height,
    depth: back - front,
    middleZ: (back + front) / 2,
  };
}

/** What stands on the apron is kept this far clear of the parked aircraft's wings and nose. */
const CLEAR_OF_AIRCRAFT: Meters = 5;

/**
 * The ground the parked aircraft takes, from the hangar's door to past its nose and out past
 * its wingtips, in the apron scenery's frame: from the middle of the door, z negative outwards.
 *
 * @param doorZ where the door stands along z
 * @param standZ where the aircraft's middle stands (see `rampStandZ`)
 */
export function rampClearGround(
  doorZ: Meters,
  standZ: Meters,
  length: Meters,
  span: Meters
): { minX: Meters; maxX: Meters; minZ: Meters; maxZ: Meters } {
  const half = span / 2 + CLEAR_OF_AIRCRAFT;
  return {
    minX: -half,
    maxX: half,
    minZ: standZ - length / 2 - CLEAR_OF_AIRCRAFT - doorZ,
    maxZ: 0,
  };
}

/**
 * How far the camera may stand from what it turns about, looking from `towards` (a unit
 * vector from the target to the camera), before it would pass the hangar's front wall.
 *
 * @param targetZ where the camera turns about, along z
 * @param doorDistance from the hall's middle to its door
 * @param most the farthest it may stand in any direction
 */
export function rampCameraReach(
  towards: { z: number },
  targetZ: Meters,
  doorDistance: Meters,
  most: Meters
): Meters {
  if (towards.z <= 0) return most;
  const wall = -doorDistance - WALL_STANDOFF;
  return Math.max(0, Math.min(most, (wall - targetZ) / towards.z));
}

/**
 * How much of the light on level ground the aircraft's shadow takes away: the sun's share of
 * it, the rest being the sky's (see `SkyLook`). Nothing at night or under a full deck.
 *
 * @param sunLuma the sunlight's brightness on a surface facing the sun
 * @param sunUp the sun's height as the up part of its direction, -1 to 1
 * @param ambientLuma the light on level ground from the sky and the surroundings
 */
export function shadowDepth(sunLuma: number, sunUp: number, ambientLuma: number): number {
  const sun = sunLuma * Math.max(0, sunUp);
  return sun + ambientLuma > 0 ? sun / (sun + ambientLuma) : 0;
}

/** Every corner of an object's meshes, in the object's own frame: x, y, z in turn. */
export function cornersOf(object: Object3D): Float32Array {
  object.updateMatrixWorld(true);
  const toObject = new Matrix4().copy(object.matrixWorld).invert();
  const meshes: Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof Mesh && child.geometry.getAttribute('position')) meshes.push(child);
  });
  const count = meshes.reduce(
    (sum, mesh) => sum + (mesh.geometry.getAttribute('position') as BufferAttribute).count,
    0
  );
  const corners = new Float32Array(count * 3);
  const at = new Vector3();
  const matrix = new Matrix4();
  let offset = 0;
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position') as BufferAttribute;
    matrix.multiplyMatrices(toObject, mesh.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(matrix);
      corners[offset++] = at.x;
      corners[offset++] = at.y;
      corners[offset++] = at.z;
    }
  }
  return corners;
}

/** The fuselage's width is taken this share of its length back from the nose, and this far up. */
const WIDTH_STATION = 0.15;
const WIDTH_ABOVE_GROUND: Meters = 0.5;
const WIDTH_SLICE: Meters = 0.4;

/**
 * How an aircraft is laid out on the ground, from its corners (see `cornersOf`) as it stands,
 * x right wing, y up, z towards the tail.
 */
export function parkedShape(corners: ArrayLike<number>): ParkedShape {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < corners.length; i += 3) {
    const x = corners[i] ?? 0;
    const y = corners[i + 1] ?? 0;
    const z = corners[i + 2] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  // The wingtips: where the corners reach farthest out to either side.
  const farthest = Math.max(-minX, maxX);
  let tipZ = 0;
  let tips = 0;
  // The fuselage's width a little behind the cockpit, clear of the gear.
  const stationZ = minZ + WIDTH_STATION * (maxZ - minZ);
  let halfWidth = 0;
  for (let n = 0; n < corners.length; n += 3) {
    const x = corners[n] ?? 0;
    const y = corners[n + 1] ?? 0;
    const z = corners[n + 2] ?? 0;
    if (Math.abs(x) > farthest * 0.98) {
      tipZ += z;
      tips += 1;
    }
    if (Math.abs(z - stationZ) < WIDTH_SLICE && y > minY + WIDTH_ABOVE_GROUND) {
      halfWidth = Math.max(halfWidth, Math.abs(x));
    }
  }
  return {
    noseZ: minZ,
    tailZ: maxZ,
    span: maxX - minX,
    wingtipZ: tips > 0 ? tipZ / tips : (minZ + maxZ) / 2,
    halfWidth,
  };
}

/**
 * A shape moved along z, from the aircraft's frame to the scene's or the scenery's. Across it
 * stays where it is: the aircraft is parked on the middle of the lead-in line.
 */
export function shapeMoved(shape: ParkedShape, dz: Meters): ParkedShape {
  return {
    noseZ: shape.noseZ + dz,
    tailZ: shape.tailZ + dz,
    span: shape.span,
    wingtipZ: shape.wingtipZ + dz,
    halfWidth: shape.halfWidth,
  };
}
