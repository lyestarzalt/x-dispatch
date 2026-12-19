import { describe, expect, it } from 'vitest';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import { leafTravel, splitDoor } from './splitDoor';

/** One triangle spanning x from `from` to `to`. */
function triangle(from: number, to: number): number[] {
  return [from, 0, 0, to, 0, 0, from, 14, 0];
}

function doorOf(...spans: [number, number][]): AircraftModel {
  const positions = spans.flatMap(([from, to]) => triangle(from, to));
  const part: AircraftModelPart = {
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    uvs: new Float32Array((positions.length / 3) * 2),
    doubleSided: false,
    glass: false,
    texture: 'door',
    normalMap: null,
    gloss: null,
    metalness: null,
  };
  return {
    parts: [part],
    lights: [],
    textures: {},
    boundsMin: [-42, 0, 0],
    boundsMax: [42, 14, 0],
    triangleCount: spans.length,
  };
}

describe('splitDoor', () => {
  // Laminar's `app_hangar1_door1.obj` stacks its leaves from 22 m to 42 m each side of the middle.
  const [left, right] = splitDoor(doorOf([-42, -32], [-32, -22], [22, 42]));

  it('cuts the door into the stack at each side', () => {
    expect([left.minX, left.maxX]).toEqual([-42, -22]);
    expect(left.parts[0]?.positions).toHaveLength(18);
    expect([right.minX, right.maxX]).toEqual([22, 42]);
    expect(right.parts[0]?.positions).toHaveLength(9);
    expect(right.parts[0]?.texture).toBe('door');
  });

  it('slides leaves a stack-width apart, the last one stopping at the middle', () => {
    expect(leafTravel(left)).toEqual([20, 22]);
    expect(leafTravel(right)).toEqual([20, 22]);
  });

  it('needs no leaf when a stack already reaches the middle', () => {
    const [whole] = splitDoor(doorOf([-42, 0]));
    expect(leafTravel(whole)).toEqual([]);
  });
});
