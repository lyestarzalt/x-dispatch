import type { Degrees, Meters } from '@/types/units';

/**
 * The ground equipment set round an aircraft parked on the ramp in the 3D preview, as files of
 * X-Plane's airport library (under `airport scenery`). Only these may be asked for.
 */
export const RAMP_EQUIPMENT = {
  cone: 'Common_Elements/Miscellaneous/traffic_cone_1.obj',
  gpu: 'Ramp_Equipment/GPU_1.obj',
  tug: 'Ramp_Equipment/Tow_Tractor_2.obj',
  beltLoader: 'Ramp_Equipment/Belt_Loader.obj',
  baggageCart: 'Ramp_Equipment/bagg_cart_10ft_2.obj',
  stairs: 'Ramp_Equipment/boarding_ramp_2.obj',
} as const;

export type RampEquipmentKind = keyof typeof RAMP_EQUIPMENT;

/** At most this many pieces are placed round one aircraft. */
export const MOST_RAMP_PIECES = 64;

/**
 * One piece of equipment where it stands, in the apron scenery's frame: from the middle of the
 * hangar door, x across it, z negative out on the apron; heading clockwise from facing out.
 */
export interface RampPlacement {
  kind: RampEquipmentKind;
  x: Meters;
  z: Meters;
  heading: Degrees;
}

/** What the equipment is set round, in the same frame as `RampPlacement`. */
export interface ParkedShape {
  /** The nose's and the tail's z: the nose points out on the apron, so it is the smaller. */
  noseZ: Meters;
  tailZ: Meters;
  span: Meters;
  /** Where along z the wingtips are. */
  wingtipZ: Meters;
  /** Half the fuselage's width behind the cockpit. */
  halfWidth: Meters;
}

/** Wider than this, the aircraft is met by a tug, a power unit and cones. */
const SERVICED_SPAN: Meters = 15;
/** Wider than this it is an airliner: stairs to its door, a belt loader and carts at its hold. */
const AIRLINER_SPAN: Meters = 28;
/** The tug's length from its towing hitch to its front (Tow_Tractor_2). */
const TUG_LENGTH: Meters = 5.25;
/** Gaps on the ramp, as a ground crew keeps them. */
const TUG_TO_NOSE: Meters = 2;
const CONE_OUTBOARD: Meters = 1.2;
const CONE_BEHIND_TAIL: Meters = 1.5;
const GPU_OUTBOARD: Meters = 3.5;
const STAIRS_OUTBOARD: Meters = 3;
const LOADER_OUTBOARD: Meters = 2.5;
const CART_OUTBOARD: Meters = 7;
const CART_SPACING: Meters = 5;
/** Where the front door, the power socket and the aft hold are, as shares of the length. */
const FRONT_DOOR = 0.12;
const POWER_SOCKET = 0.08;
const AFT_HOLD = 0.68;

/**
 * The equipment round a parked aircraft: none round a light aircraft; past light aviation a tug
 * at the nose, a power unit by it and cones at the wingtips and tail; for an airliner stairs at
 * the front door, and a belt loader with baggage carts at the hold.
 */
export function planRampEquipment(shape: ParkedShape): RampPlacement[] {
  const pieces: RampPlacement[] = [];
  const length = shape.tailZ - shape.noseZ;
  if (shape.span >= SERVICED_SPAN) {
    // The tug faces the aircraft, its front a little short of the nose.
    pieces.push({ kind: 'tug', x: 0, z: shape.noseZ - TUG_TO_NOSE - TUG_LENGTH, heading: 180 });
    pieces.push({
      kind: 'gpu',
      x: shape.halfWidth + GPU_OUTBOARD,
      z: shape.noseZ + POWER_SOCKET * length,
      heading: 90,
    });
    for (const side of [-1, 1]) {
      pieces.push({
        kind: 'cone',
        x: side * (shape.span / 2 + CONE_OUTBOARD),
        z: shape.wingtipZ,
        heading: 0,
      });
    }
    pieces.push({ kind: 'cone', x: 0, z: shape.tailZ + CONE_BEHIND_TAIL, heading: 0 });
  }
  if (shape.span >= AIRLINER_SPAN) {
    pieces.push({
      kind: 'stairs',
      x: -(shape.halfWidth + STAIRS_OUTBOARD),
      z: shape.noseZ + FRONT_DOOR * length,
      heading: 0,
    });
    const holdZ = shape.noseZ + AFT_HOLD * length;
    pieces.push({ kind: 'beltLoader', x: shape.halfWidth + LOADER_OUTBOARD, z: holdZ, heading: 0 });
    for (const step of [0, 1]) {
      pieces.push({
        kind: 'baggageCart',
        x: shape.halfWidth + CART_OUTBOARD,
        z: holdZ + step * CART_SPACING,
        heading: 0,
      });
    }
  }
  return pieces.slice(0, MOST_RAMP_PIECES);
}

/**
 * Whether something asked for over the bridge is a list of placements this module would make.
 */
export function isRampPlacementList(value: unknown): value is RampPlacement[] {
  return (
    Array.isArray(value) &&
    value.length <= MOST_RAMP_PIECES &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        Object.hasOwn(RAMP_EQUIPMENT, (item as RampPlacement).kind) &&
        [
          (item as RampPlacement).x,
          (item as RampPlacement).z,
          (item as RampPlacement).heading,
        ].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 10_000)
    )
  );
}
