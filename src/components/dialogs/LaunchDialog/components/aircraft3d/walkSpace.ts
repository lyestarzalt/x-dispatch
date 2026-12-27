import type { Meters, MetersPerSecond, Radians, Seconds } from '@/types/units';

/** A person walking round the aircraft. */
export const WALKER: {
  eyeHeight: Meters;
  crouchedEyeHeight: Meters;
  /** What has to be clear overhead to pass: standing, and bent double. */
  headroom: Meters;
  crouchedHeadroom: Meters;
  /** Anything lower than this is stepped over: a chock, a hose, a tie-down ring. */
  stepOver: Meters;
  bodyRadius: Meters;
  pace: MetersPerSecond;
  briskPace: MetersPerSecond;
} = {
  eyeHeight: 1.7,
  crouchedEyeHeight: 1,
  headroom: 1.85,
  crouchedHeadroom: 1.15,
  stepOver: 0.25,
  bodyRadius: 0.3,
  pace: 1.4,
  briskPace: 3,
};

/** The apron in front of the hall's door, for a person who walks out through it. */
export interface WalkApron {
  /** The door's opening across the hall. */
  doorLeft: Meters;
  doorRight: Meters;
  /** Whether the door stands open. */
  open: boolean;
  /** From the floor's edge inside the door to the first ground outside it: the wall between. */
  wall: Meters;
  /** How far out from the door the apron can be walked, and how far to either side. */
  reach: Meters;
  halfWidth: Meters;
}

/** The ground a person can be on: the hall's floor, and the apron beyond its door at negative z. */
export interface WalkGround {
  halfWidth: Meters;
  halfDepth: Meters;
  apron?: WalkApron;
}

/** Whether a place is off the ground a person can be on: beyond a wall, or in a shut doorway. */
export function offGround(ground: WalkGround, x: Meters, z: Meters): boolean {
  const { halfWidth, halfDepth, apron } = ground;
  if (Math.abs(x) <= halfWidth && Math.abs(z) <= halfDepth) return false;
  if (!apron) return true;
  const outside = -halfDepth - apron.wall;
  if (z < outside) return z < -halfDepth - apron.reach || Math.abs(x) > apron.halfWidth;
  // In the wall's thickness: only the open doorway is a way through.
  const inDoorway =
    x >= apron.doorLeft + WALKER.bodyRadius && x <= apron.doorRight - WALKER.bodyRadius;
  return !(apron.open && z < -halfDepth && inDoorway);
}

/** Side of one square of the floor plan. */
const CELL: Meters = 0.2;
/** A triangle is sampled no finer than this many steps a side, however large it is. */
const MOST_STEPS = 256;
/** Points round the body checked against the plan, besides its middle. */
const AROUND = 8;

export interface Place {
  x: Meters;
  z: Meters;
}

export interface WalkSpace {
  /** Adds one triangle of something that stands in the hall, in metres from its middle. */
  add: (
    ax: Meters,
    ay: Meters,
    az: Meters,
    bx: Meters,
    by: Meters,
    bz: Meters,
    cx: Meters,
    cy: Meters,
    cz: Meters
  ) => void;
  /** Whether a person cannot stand here: a wall, or something lower than `headroom` overhead. */
  blocked: (x: Meters, z: Meters, headroom: Meters) => boolean;
}

/**
 * The floor of a hall as a plan of where a person can walk. Each square remembers the lowest
 * thing above it that cannot be stepped over, so a wing is walked under where it is high enough
 * and round where it is not, and bending down gets under more of it.
 */
export function createWalkSpace(halfWidth: Meters, halfDepth: Meters): WalkSpace {
  const columns = Math.max(1, Math.ceil((halfWidth * 2) / CELL));
  const rows = Math.max(1, Math.ceil((halfDepth * 2) / CELL));
  const lowest = new Float32Array(columns * rows).fill(Infinity);
  const cellAt = (x: Meters, z: Meters): number => {
    const column = Math.floor((x + halfWidth) / CELL);
    const row = Math.floor((z + halfDepth) / CELL);
    return column < 0 || column >= columns || row < 0 || row >= rows ? -1 : row * columns + column;
  };
  const overhead = (x: Meters, z: Meters): Meters => {
    const cell = cellAt(x, z);
    return cell < 0 ? -Infinity : (lowest[cell] ?? Infinity);
  };

  return {
    add(ax, ay, az, bx, by, bz, cx, cy, cz) {
      if (Math.max(ay, by, cy) < WALKER.stepOver || Math.min(ay, by, cy) >= WALKER.headroom) return;
      const across = Math.max(
        Math.hypot(bx - ax, bz - az),
        Math.hypot(cx - ax, cz - az),
        Math.hypot(cx - bx, cz - bz)
      );
      const steps = Math.min(MOST_STEPS, Math.max(1, Math.ceil(across / (CELL / 2))));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const u = i / steps;
          const v = j / steps;
          const w = 1 - u - v;
          const y = ay * w + by * u + cy * v;
          if (y < WALKER.stepOver) continue;
          const cell = cellAt(ax * w + bx * u + cx * v, az * w + bz * u + cz * v);
          if (cell >= 0 && y < (lowest[cell] ?? Infinity)) lowest[cell] = y;
        }
      }
    },

    blocked(x, z, headroom) {
      if (overhead(x, z) < headroom) return true;
      for (let i = 0; i < AROUND; i++) {
        const angle = (i / AROUND) * Math.PI * 2;
        const edgeX = x + Math.cos(angle) * WALKER.bodyRadius;
        const edgeZ = z + Math.sin(angle) * WALKER.bodyRadius;
        if (overhead(edgeX, edgeZ) < headroom) return true;
      }
      return false;
    },
  };
}

/**
 * One step from `from`. `heading` is the way the walker faces, turned from negative z towards
 * negative x as a three.js camera's yaw is; `ahead` and `aside` are -1, 0 or 1. Against an
 * obstacle the step slides along it instead of stopping dead.
 */
export function walkStep(
  from: Place,
  heading: Radians,
  ahead: number,
  aside: number,
  distance: Meters,
  blocked: (x: Meters, z: Meters) => boolean
): Place {
  const length = Math.hypot(ahead, aside);
  if (length === 0 || distance <= 0) return from;
  const dx = ((-Math.sin(heading) * ahead + Math.cos(heading) * aside) / length) * distance;
  const dz = ((-Math.cos(heading) * ahead - Math.sin(heading) * aside) / length) * distance;
  const tries: Place[] = [
    { x: from.x + dx, z: from.z + dz },
    { x: from.x + dx, z: from.z },
    { x: from.x, z: from.z + dz },
  ];
  return tries.find((place) => !blocked(place.x, place.z)) ?? from;
}

/** The free spot nearest to `wanted`, searched outwards in rings; `wanted` itself when free. */
export function nearestFreePlace(
  wanted: Place,
  blocked: (x: Meters, z: Meters) => boolean,
  reach: Meters
): Place {
  if (!blocked(wanted.x, wanted.z)) return wanted;
  for (let radius = 0.5; radius <= reach; radius += 0.5) {
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const place = {
        x: wanted.x + Math.cos(angle) * radius,
        z: wanted.z + Math.sin(angle) * radius,
      };
      if (!blocked(place.x, place.z)) return place;
    }
  }
  return wanted;
}

/**
 * The walk's keys, by position on the keyboard (`KeyboardEvent.code`) so they sit under the same
 * fingers on any layout; the first of each is the one the hint names (see `useKeyCaps`).
 */
export const WALK_KEY_CODES = {
  move: ['KeyW', 'KeyA', 'KeyS', 'KeyD'],
  down: 'KeyQ',
  up: 'KeyE',
  turnLeft: 'KeyZ',
  turnRight: 'KeyX',
  crouch: 'KeyC',
  torch: 'KeyF',
} as const;

/** A turn key held down takes this long over a quarter turn; Shift halves it. */
export const QUARTER_TURN_S: Seconds = 1.1;

/**
 * Where the view faces after a turn key was held for `deltaS`: `turn` is 1 to the right, -1 to
 * the left. `zoom` is the lens against the one the walk began with (1 or less): zoomed in, the
 * view turns as much slower, as a drag does, so what is looked at never rushes past.
 */
export function keyTurn(
  heading: Radians,
  turn: number,
  deltaS: Seconds,
  zoom: number,
  brisk: boolean
): Radians {
  const rate = (Math.PI / 2 / QUARTER_TURN_S) * (brisk ? 2 : 1) * Math.min(1, zoom);
  return heading - turn * rate * deltaS;
}
