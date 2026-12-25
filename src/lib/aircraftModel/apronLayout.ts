import type { Meters } from '@/types/units';
import type { AgpPlacement } from './agp';
import { seededRandom } from './forest';

/**
 * The apron in front of X-Plane's hangar in the 3D preview, laid out as an airport is: a clear
 * lane from the door to the taxiway for the aircraft, a service road across it, the taxiway
 * beyond, and everything else standing in painted bays to either side. Every model is one of
 * X-Plane 12's own (physically based, `NORMAL_METALNESS`), from its airport library.
 *
 * Positions are from the middle of the hangar door, x across it and z towards the hall, so
 * everything out on the apron has a negative z; headings are clockwise from the way out of the
 * door, which is the way an object's front faces at 0.
 */

/** The concrete: this far either side of the door, this far beside the hall and out from it. */
export const APRON = { halfWidth: 210, behind: 110, depth: 200 } as const satisfies Record<
  string,
  Meters
>;
/**
 * Nothing stands in this lane from the door to past the nose of the largest aircraft parked
 * on the ramp (an A330's is about 83 m out), whatever aircraft is shown.
 */
export const CLEAR_LANE = { halfWidth: 40, to: -95 } as const satisfies Record<string, Meters>;
/** The road the ground vehicles drive along, across the apron between the lane and taxiway. */
export const SERVICE_ROAD = { z: -104, halfWidth: 4, halfLength: 205 } as const satisfies Record<
  string,
  Meters
>;
/** The taxiway across the far side; the lead-in line turns onto it by two curves this tight. */
export const TAXIWAY = {
  z: -140,
  halfWidth: 11.5,
  halfLength: 205,
  turnRadius: 25,
} as const satisfies Record<string, Meters>;
/** Where the straight lead-in line ends and its curves onto the taxiway begin. */
export const LEAD_IN_END_Z: Meters = TAXIWAY.z + TAXIWAY.turnRadius;
/** Blue edge lights along both sides of the taxiway, green ones down its centre line. */
export const TAXIWAY_EDGE_LIGHT_SPACING: Meters = 30;
export const TAXIWAY_CENTRE_LIGHT_SPACING: Meters = 15;

/**
 * How far a point lies outside the concrete, in metres; negative inside it. The ground shader
 * has its twin (see `APRON_OUTSIDE_GLSL`).
 */
export function apronOutside(x: Meters, z: Meters): Meters {
  return Math.max(Math.abs(x) - APRON.halfWidth, -z - APRON.depth, z - APRON.behind);
}

/** Whether a point lies in the aircraft's clear lane. */
export function inClearLane(x: Meters, z: Meters): boolean {
  return Math.abs(x) < CLEAR_LANE.halfWidth && z <= 0 && z > CLEAR_LANE.to;
}

/** X-Plane 12's painted lines (`sim objects/apt_lines`), each a strip of the one texture. */
export const PAINT_FILES = {
  taxi: '1_single_taxi.lin',
  roadEdge: '20_road_edge.lin',
  roadDash: '23_road_dash.lin',
  restraint: '30_red_line.lin',
} as const;
export type PaintKind = keyof typeof PAINT_FILES;

/** A line painted along these points, on the ground. */
export interface PaintedLine {
  kind: PaintKind;
  points: [Meters, Meters][];
}

/** A quarter circle about (`cx`, `cz`) from angle `from` to `to` (radians, x then z). */
function arc(cx: Meters, cz: Meters, radius: Meters, from: number, to: number): [Meters, Meters][] {
  const steps = 16;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + radius * Math.cos(angle), cz + radius * Math.sin(angle)];
  });
}

/**
 * The models measured along their length (their OBJ's least and greatest z), so each is set in
 * the middle of its bay whatever its origin.
 */
const LENGTHS: Record<string, [Meters, Meters]> = {
  'Ramp_Equipment/tow_tractor_03.obj': [-1.4, 1.6],
  'Ramp_Equipment/GPU_2.obj': [-4.2, 0.1],
  'Dynamic_Vehicles/bag_cart.obj': [-1.5, 1.4],
  'Ramp_Equipment/bagg_cart_8ft_1.obj': [-3.8, 0.1],
  'Ramp_Equipment/bagg_cart_8ft_2.obj': [-3.8, 0.1],
  'Ramp_Equipment/cont_dolly_LD3_1.obj': [-3.8, 0.1],
  'Ramp_Equipment/pax_stairs_1.obj': [-2.8, 5.1],
  'Common_Elements/Vehicles/airsideops_pickup_01.obj': [-4.5, 1.1],
  'Common_Elements/Vehicles/airsideops_pickup_02.obj': [-4.5, 1.1],
  'Common_Elements/Vehicles/airsideops_vw_01.obj': [-4.2, 1.1],
  'Common_Elements/Vehicles/airsideops_vw2_01.obj': [-3.4, 0.8],
  'Dynamic_Vehicles/Fuel_Truck_Small.obj': [-2.4, 2.8],
  'Dynamic_Vehicles/Fuel_Truck_Large.obj': [-4.6, 6.1],
  'Euro_Airports/Vehicles/Forklifts/Forklift_DFG430_yellow_palette.obj': [-2.5, 1.3],
};

/** A bay is this wide across the row; a row of them this deep. */
const BAY_WIDTH: Meters = 4.5;
const BAY_DEPTH: Meters = 10;

/**
 * The same small unevenness every time (a seeded generator, see `seededRandom`): a vehicle is
 * never parked dead square in its bay, and now and then one is left at an angle.
 */
const uneven = seededRandom(20261225);
function spread(most: number): number {
  return (uneven() * 2 - 1) * most;
}

/**
 * A row of painted bays along x from `fromX`, between `frontZ` and `frontZ - BAY_DEPTH`, each
 * holding the next model (null leaves it empty), facing out as a driver leaves it: a little
 * off the middle and off square, one in five well askew. White lines between the bays and
 * along the back.
 */
function bayRow(
  fromX: Meters,
  frontZ: Meters,
  models: (string | null)[],
  paint: PaintedLine[],
  standing: AgpPlacement[]
): void {
  const backZ = frontZ - BAY_DEPTH;
  const middleZ = frontZ - BAY_DEPTH / 2;
  const toX = fromX + Math.sign(fromX) * models.length * BAY_WIDTH;
  paint.push({
    kind: 'roadEdge',
    points: [
      [fromX, backZ],
      [toX, backZ],
    ],
  });
  for (let i = 0; i <= models.length; i++) {
    const x = fromX + Math.sign(fromX) * i * BAY_WIDTH;
    paint.push({
      kind: 'roadEdge',
      points: [
        [x, frontZ],
        [x, backZ],
      ],
    });
  }
  models.forEach((object, i) => {
    if (!object) return;
    const [least, most] = LENGTHS[object] ?? [0, 0];
    const askew = uneven() < 0.2;
    standing.push({
      object,
      x: fromX + Math.sign(fromX) * (i + 0.5) * BAY_WIDTH + spread(0.4),
      z: middleZ - (least + most) / 2 + spread(askew ? 1.5 : 0.6),
      heading: spread(askew ? 14 : 4),
      height: 0,
    });
  });
}

function at(object: string, x: Meters, z: Meters, heading: number): AgpPlacement {
  return { object, x, z, heading, height: 0 };
}

function layout(): { paint: PaintedLine[]; standing: AgpPlacement[] } {
  const paint: PaintedLine[] = [];
  const standing: AgpPlacement[] = [];

  // The taxiway's centre line, and the lead-in line's curves onto it either way (the straight
  // run from the door is drawn by the ground itself, see `LEAD_IN_END_Z`).
  paint.push({
    kind: 'taxi',
    points: [
      [-TAXIWAY.halfLength, TAXIWAY.z],
      [TAXIWAY.halfLength, TAXIWAY.z],
    ],
  });
  const r = TAXIWAY.turnRadius;
  paint.push({ kind: 'taxi', points: arc(r, LEAD_IN_END_Z, r, Math.PI, 1.5 * Math.PI) });
  paint.push({ kind: 'taxi', points: arc(-r, LEAD_IN_END_Z, r, 0, -0.5 * Math.PI) });

  // The service road: solid edges, a dashed centre.
  for (const z of [
    SERVICE_ROAD.z + SERVICE_ROAD.halfWidth,
    SERVICE_ROAD.z - SERVICE_ROAD.halfWidth,
  ]) {
    paint.push({
      kind: 'roadEdge',
      points: [
        [-SERVICE_ROAD.halfLength, z],
        [SERVICE_ROAD.halfLength, z],
      ],
    });
  }
  paint.push({
    kind: 'roadDash',
    points: [
      [-SERVICE_ROAD.halfLength, SERVICE_ROAD.z],
      [SERVICE_ROAD.halfLength, SERVICE_ROAD.z],
    ],
  });

  // Right of the lane, the equipment lot behind its red restraint line: a row of what a ground
  // crew drives, then what it tows and lifts, bays left empty where something is out working.
  const lotX = CLEAR_LANE.halfWidth + 12;
  paint.push({
    kind: 'restraint',
    points: [
      [lotX - 2, -18],
      [lotX - 2, -66],
    ],
  });
  bayRow(
    lotX,
    -22,
    [
      'Ramp_Equipment/tow_tractor_03.obj',
      null,
      'Common_Elements/Vehicles/airsideops_vw2_01.obj',
      'Dynamic_Vehicles/Fuel_Truck_Small.obj',
      null,
      'Common_Elements/Vehicles/airsideops_pickup_02.obj',
      null,
      'Ramp_Equipment/pax_stairs_1.obj',
    ],
    paint,
    standing
  );
  bayRow(
    lotX,
    -44,
    [
      'Ramp_Equipment/GPU_2.obj',
      null,
      'Ramp_Equipment/bagg_cart_8ft_1.obj',
      'Ramp_Equipment/bagg_cart_8ft_2.obj',
      null,
      'Euro_Airports/Vehicles/Forklifts/Forklift_DFG430_yellow_palette.obj',
      null,
      null,
    ],
    paint,
    standing
  );
  const MISC = 'Common_Elements/Miscellaneous';
  standing.push(
    // The lot's corner: cones stacked by the restraint line, a bin and a skip at the back.
    at(`${MISC}/traffic_cone_stack_2.obj`, lotX - 0.8, -17, 20),
    at(`${MISC}/traffic_cone_2.obj`, lotX + 1.2, -16.2, 0),
    at(`${MISC}/traffic_cone_2.obj`, lotX + 2.1, -16.6, 0),
    at(`${MISC}/fire_extinguisher_2.obj`, lotX - 1, -66.8, 270),
    at(`${MISC}/dumpster_6Y_1.obj`, lotX + 39, -58.5, 180),
    at(`${MISC}/dumpster_6Y_1.obj`, lotX + 41.3, -58.4, 184),
    at(`${MISC}/barrel_trash_can.obj`, lotX + 43.6, -57.9, 0),
    at(`${MISC}/propane_tank_100G.obj`, lotX + 35, -60, 90)
  );

  // Beside the hangar, where the hangar crew sits out: the ops trailer with its unit, a picnic
  // table with chairs pulled up, a grill, the flag.
  const opsX = -(CLEAR_LANE.halfWidth + 22);
  const CAMP = 'Common_Elements/camping';
  standing.push(
    at(`${MISC}/const_trailer_1.obj`, opsX - 8, -8, 90),
    at(`${MISC}/AC_pad_medium_1.obj`, opsX - 8, -3.2, 0),
    at(`${MISC}/table_picnic_1.obj`, opsX + 5, -13, 12),
    at(`${CAMP}/chair_02_blue.obj`, opsX + 3.4, -15.1, 200),
    at(`${CAMP}/chair_01_black.obj`, opsX + 7.1, -14.2, 145),
    at(`${CAMP}/chair_01_black.obj`, opsX + 6.3, -11.2, 20),
    at(`${CAMP}/cooler_01_blue.obj`, opsX + 3, -11.6, 30),
    at(`${MISC}/grill_weber.obj`, opsX + 9.5, -10.5, 0),
    at(`${MISC}/trash_can_1.obj`, opsX + 1.5, -9.6, 0),
    at(`${MISC}/flagpole_20m_1.obj`, opsX + 13, -4, 0),
    at(`${MISC}/p_potty_1.obj`, opsX - 20, -3, 180),
    at(`${MISC}/transformer_1.obj`, CLEAR_LANE.halfWidth + 8, -2.5, 0),
    at('Common_Elements/Fence_Facades/bollard_1.obj', CLEAR_LANE.halfWidth + 6, -4.5, 0),
    at('Common_Elements/Fence_Facades/bollard_1.obj', CLEAR_LANE.halfWidth + 10, -4.5, 0)
  );

  // Left of the lane, further out: the fuel station with its truck and extinguisher, a van in
  // the one bay, and the gliding club's trailers left where they were unhitched.
  const leftX = -(CLEAR_LANE.halfWidth + 12);
  paint.push({
    kind: 'restraint',
    points: [
      [leftX + 2, -40],
      [leftX + 2, -88],
    ],
  });
  bayRow(
    leftX,
    -44,
    [
      'Common_Elements/Vehicles/airsideops_vw_01.obj',
      null,
      'Dynamic_Vehicles/Fuel_Truck_Large.obj',
    ],
    paint,
    standing
  );
  const FUEL = 'Euro_Airports/Objects/Fuel';
  standing.push(
    at(`${FUEL}/fuel_station_white_avgas100LL.obj`, leftX - 22, -70, 90),
    at(`${FUEL}/fuel_station_control_pad.obj`, leftX - 22, -74, 90),
    at(`${FUEL}/container_fire_extinguisher_metal.obj`, leftX - 26, -67, 90),
    at(`${MISC}/traffic_pole_1.obj`, leftX - 18, -65, 0),
    at(`${MISC}/traffic_pole_1.obj`, leftX - 18, -75, 0),
    at('Euro_Airports/Vehicles/Sailplane_Trailers/sailplane_trailer_10m.obj', -138, -52, 76),
    at('Euro_Airports/Vehicles/Sailplane_Trailers/sailplane_trailer_var1.obj', -140, -60, 83),
    at('Euro_Airports/Vehicles/Sailplane_Trailers/sailplane_trailer_10m_open.obj', -137, -69, 71)
  );

  // Masts in one row between the road and the taxiway, lighting the apron towards the hangar.
  for (const x of [-180, -120, -60, 60, 120, 180]) {
    standing.push(at('Common_Elements/Lighting/flood_2_led_26m_dir.obj', x, -114, 180));
  }

  standing.push(
    // Along the hangar's own front.
    at('Common_Elements/Lighting/flood_1_led_16m_dir.obj', -52, -12, 180),
    at('Common_Elements/Lighting/flood_1_led_16m_dir.obj', 52, -12, 180),
    at('Common_Elements/Hangars/hangar_40x26_1.agp', -112, 6, 0),
    at('Common_Elements/Hangars/hangar_40x26_3.agp', 118, 2, 0),
    // Across the taxiway, one straight row facing this way, the tower at the end of it.
    at('Common_Elements/Hangars/hangar_40x26_2.agp', -98, -178, 180),
    at('Common_Elements/Hangars/hangar_40x26_4.agp', -54, -178, 180),
    at('Common_Elements/Hangars/hangar_40x26_1.agp', 60, -178, 180),
    at('Common_Elements/Hangars/hangar_40x26_3.agp', 104, -178, 180),
    at('Modern_Airports/Control_Towers/35m_modern.agp', -18, -184, 0),
    // X-Plane's own windsock and airport beacon, which it sets at every airport.
    at('../sim objects/landscape/windsock.obj', -150, -165, 0),
    at('../sim objects/apt_beacons/beacon_airport.obj', 150, -182, 0)
  );
  return { paint, standing };
}

const PLANNED = layout();
/** The painted lines on the apron. */
export const APRON_PAINT: readonly PaintedLine[] = PLANNED.paint;
/** What stands on the apron, in the library's own files. */
export const APRON_STANDING: readonly AgpPlacement[] = PLANNED.standing;

/**
 * What grows round the apron, each drawn by one of X-Plane 12's forests: tall trees, the low
 * growth at a wood's edge, and weeds where the concrete meets something the sweeper misses.
 */
export type PlantKind = 'tree' | 'undergrowth' | 'weeds';
export interface Planting {
  kind: PlantKind;
  x: Meters;
  z: Meters;
}

/**
 * Stands of trees on the grass off the concrete, each this wide with so many trees: beside the
 * hangars, framing them seen from the aircraft's nose, and behind the far row, over whose
 * roofs they show seen from the tail.
 */
const STANDS: { x: Meters; z: Meters; radius: Meters; trees: number }[] = [
  { x: -246, z: 42, radius: 24, trees: 8 },
  { x: -264, z: -32, radius: 20, trees: 6 },
  { x: -238, z: 98, radius: 16, trees: 4 },
  { x: 252, z: 58, radius: 26, trees: 9 },
  { x: 244, z: -54, radius: 16, trees: 4 },
  { x: 280, z: 4, radius: 18, trees: 5 },
  { x: -228, z: -236, radius: 18, trees: 5 },
  { x: -164, z: -242, radius: 20, trees: 6 },
  { x: -58, z: -252, radius: 28, trees: 9 },
  { x: 44, z: -246, radius: 24, trees: 7 },
  { x: 150, z: -238, radius: 18, trees: 5 },
  { x: 222, z: -258, radius: 18, trees: 4 },
];

/**
 * Weeds are drawn only this near the door: a tuft under a metre tall is lost further out, where
 * the camera on the ramp never comes.
 */
export const WEEDS_REACH: Meters = 100;
/** The feet of the masts, walls and bins near the door that weeds grow round. */
const WEEDY_CORNERS: [Meters, Meters][] = [
  // The hangar's front corners, the masts along its front, the transformer.
  [-44, -0.6],
  [44, -0.6],
  [-52, -12],
  [52, -12],
  [CLEAR_LANE.halfWidth + 8, -1.2],
  // The ops trailer's wheels and the portable toilet behind it.
  [-(CLEAR_LANE.halfWidth + 22) - 8, -10.6],
  [-(CLEAR_LANE.halfWidth + 22) - 20, -4.4],
  // The far ends of the red restraint lines, by the lot's fire extinguisher and on the left.
  [CLEAR_LANE.halfWidth + 10.5, -67.4],
  [-(CLEAR_LANE.halfWidth + 12) + 2.6, -39.4],
];

/** The chain-link fence (X-Plane's airport fence facade) round the airside, as straight runs. */
export const FENCE_FILE = 'Common_Elements/Fence_Facades/fence_apt_1.fac';
/**
 * Where the fence runs: across the gaps between the hangar and its neighbours on the line of
 * their fronts, on to the concrete's edges and along them, and behind the far row.
 */
export const APRON_FENCES: readonly [[Meters, Meters], [Meters, Meters]][] = [
  [
    [-44.5, 3],
    [-88, 3],
  ],
  [
    [-133.5, 3],
    [-213, 3],
  ],
  [
    [-213, 3],
    [-213, -207],
  ],
  [
    [44.5, 1.5],
    [97, 1.5],
  ],
  [
    [142, 1.5],
    [213, 1.5],
  ],
  [
    [213, 1.5],
    [213, -207],
  ],
  [
    [-213, -207],
    [213, -207],
  ],
];

function greenery(): Planting[] {
  const random = seededRandom(20261226);
  const planting: Planting[] = [];
  const around = (x: Meters, z: Meters, least: Meters, most: Meters): [Meters, Meters] => {
    const away = least + (most - least) * Math.sqrt(random());
    const angle = random() * 2 * Math.PI;
    return [x + away * Math.cos(angle), z + away * Math.sin(angle)];
  };
  for (const stand of STANDS) {
    for (let i = 0; i < stand.trees; i++) {
      const [x, z] = around(stand.x, stand.z, 0, stand.radius);
      planting.push({ kind: 'tree', x, z });
    }
    // The low growth keeps to the wood's edge, where the light reaches it.
    for (let i = 0; i < stand.trees; i++) {
      const [x, z] = around(stand.x, stand.z, stand.radius * 0.7, stand.radius * 1.2);
      planting.push({ kind: 'undergrowth', x, z });
    }
  }
  // Grass grows along the foot of a fence, where no mower or sweeper reaches: tufts either side
  // of each run near the door, in patches with bare stretches between.
  for (const [from, to] of APRON_FENCES) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    for (let along = 0; along < length; along += 0.9) {
      const t = along / length;
      const x = from[0] + (to[0] - from[0]) * t;
      const z = from[1] + (to[1] - from[1]) * t;
      if (Math.hypot(x, z) >= WEEDS_REACH || random() < 0.45) continue;
      const side = random() < 0.5 ? -1 : 1;
      const off = side * (0.15 + random() * 0.6);
      const across = [-(to[1] - from[1]) / length, (to[0] - from[0]) / length] as const;
      planting.push({ kind: 'weeds', x: x + across[0] * off, z: z + across[1] * off });
    }
  }
  for (const [cx, cz] of WEEDY_CORNERS) {
    const tufts = 4 + Math.floor(random() * 4);
    for (let i = 0; i < tufts; i++) {
      const [x, z] = around(cx, cz, 0.5, 1.6);
      planting.push({ kind: 'weeds', x, z });
    }
  }
  return planting;
}

/** What grows round the apron, in the order it is planted. */
export const APRON_GREENERY: readonly Planting[] = greenery();
