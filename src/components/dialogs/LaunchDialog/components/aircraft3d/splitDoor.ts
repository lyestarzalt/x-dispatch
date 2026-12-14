import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';

/** The door leaves stacked at one side of the opening. */
export interface DoorStack {
  parts: AircraftModelPart[];
  /** The stack's extent across the opening. */
  minX: Meters;
  maxX: Meters;
}

function trianglesWhere(part: AircraftModelPart, keep: (centreX: number) => boolean) {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (let t = 0; t < part.positions.length / 9; t++) {
    const p = t * 9;
    const x = [part.positions[p] ?? 0, part.positions[p + 3] ?? 0, part.positions[p + 6] ?? 0];
    if (!keep((x[0]! + x[1]! + x[2]!) / 3)) continue;
    for (let i = 0; i < 9; i++) {
      positions.push(part.positions[p + i] ?? 0);
      normals.push(part.normals[p + i] ?? 0);
    }
    for (let i = 0; i < 6; i++) uvs.push(part.uvs[t * 6 + i] ?? 0);
    minX = Math.min(minX, ...x);
    maxX = Math.max(maxX, ...x);
  }
  return { positions, normals, uvs, minX, maxX };
}

/**
 * X-Plane models the hangar door open: its leaves stacked at the two sides. This cuts that one
 * mesh into the left stack (x below 0) and the right one, so each can be drawn again as the
 * leaves that slide out to close the opening.
 */
export function splitDoor(door: AircraftModel): [DoorStack, DoorStack] {
  const stacks = [-1, 1].map((side): DoorStack => {
    const stack: DoorStack = { parts: [], minX: Infinity, maxX: -Infinity };
    for (const part of door.parts) {
      const half = trianglesWhere(part, (x) => Math.sign(x || 1) === side);
      if (half.positions.length === 0) continue;
      stack.parts.push({
        ...part,
        positions: new Float32Array(half.positions),
        normals: new Float32Array(half.normals),
        uvs: new Float32Array(half.uvs),
      });
      stack.minX = Math.min(stack.minX, half.minX);
      stack.maxX = Math.max(stack.maxX, half.maxX);
    }
    return stack;
  });
  return stacks as [DoorStack, DoorStack];
}

/**
 * How far each sliding leaf of a stack travels to close its half of the opening, which ends at
 * x = 0: one stack-width apart, the last stopping at the middle. Empty when the stack already
 * reaches the middle.
 */
export function leafTravel(stack: DoorStack): Meters[] {
  const width = stack.maxX - stack.minX;
  const gap = Math.min(Math.abs(stack.minX), Math.abs(stack.maxX));
  if (!(width > 0) || !(gap > 0)) return [];
  return Array.from({ length: Math.ceil(gap / width) }, (_, i) => Math.min((i + 1) * width, gap));
}
