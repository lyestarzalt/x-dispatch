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

/**
 * How much of the light on level ground the aircraft takes away by standing between it and the
 * sky: the sky's share (what `shadowDepth` leaves), fading out as night falls, when the apron is
 * lit by its floodlights instead.
 *
 * @param dark how dark it is outdoors, 0 at midday to nearly 1 at night (see `SkyLook.dark`)
 */
export function skyShadowDepth(
  sunLuma: number,
  sunUp: number,
  ambientLuma: number,
  dark: number
): number {
  if (!(ambientLuma > 0)) return 0;
  return (1 - shadowDepth(sunLuma, sunUp, ambientLuma)) * (1 - Math.min(1, Math.max(0, dark)));
}

/**
 * Whether the hall's lamps keep a shadow map each for the aircraft. Only while it stands under
 * them: on the ramp they cannot reach it, and their six maps together with the five the ramp
 * uses (the sun's and the sky pool's four, see `RampSkyShadow`) leave a painted part no room
 * under the 16 textures a shader may read, so its shader fails to build.
 */
export function lampsShadowAircraft(lampsOn: boolean, onRamp: boolean): boolean {
  return lampsOn && !onRamp;
}
