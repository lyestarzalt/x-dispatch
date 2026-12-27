import { describe, expect, it } from 'vitest';
import {
  QUARTER_TURN_S,
  WALKER,
  createWalkSpace,
  keyTurn,
  nearestFreePlace,
  offGround,
  walkStep,
} from './walkSpace';

/** A 20 by 20 m hall with a wing 4 m wide across it at z = 0, `height` above the floor. */
function hallWithWing(height: number) {
  const space = createWalkSpace(10, 10);
  space.add(-5, height, -2, 5, height, -2, 5, height, 2);
  space.add(-5, height, -2, 5, height, 2, -5, height, 2);
  return space;
}

describe('createWalkSpace', () => {
  it('lets a person under a high wing and stops them at a low one', () => {
    expect(hallWithWing(2.4).blocked(0, 0, WALKER.headroom)).toBe(false);
    expect(hallWithWing(1.5).blocked(0, 0, WALKER.headroom)).toBe(true);
  });

  it('lets a person bent double under a wing they cannot walk under', () => {
    const space = hallWithWing(1.5);
    expect(space.blocked(0, 0, WALKER.crouchedHeadroom)).toBe(false);
    expect(hallWithWing(0.9).blocked(0, 0, WALKER.crouchedHeadroom)).toBe(true);
  });

  it('ignores what can be stepped over', () => {
    expect(hallWithWing(0.1).blocked(0, 0, WALKER.headroom)).toBe(false);
  });

  it('stops a person a body width short of the wing and at the walls', () => {
    const space = hallWithWing(1.5);
    expect(space.blocked(0, -2.2, WALKER.headroom)).toBe(true);
    expect(space.blocked(0, -2.6, WALKER.headroom)).toBe(false);
    expect(space.blocked(9.9, 6, WALKER.headroom)).toBe(true);
    expect(space.blocked(11, 6, WALKER.headroom)).toBe(true);
  });
});

describe('walkStep', () => {
  const open = () => false;

  it('walks the way the walker faces', () => {
    const step = walkStep({ x: 0, z: 0 }, 0, 1, 0, 2, open);
    expect(step.x).toBeCloseTo(0);
    expect(step.z).toBeCloseTo(-2);
    const turned = walkStep({ x: 0, z: 0 }, Math.PI / 2, 1, 0, 2, open);
    expect(turned.x).toBeCloseTo(-2);
    expect(turned.z).toBeCloseTo(0);
  });

  it('covers no more ground diagonally than straight', () => {
    const step = walkStep({ x: 0, z: 0 }, 0, 1, 1, 2, open);
    expect(Math.hypot(step.x, step.z)).toBeCloseTo(2);
  });

  it('slides along a wall instead of stopping', () => {
    const wall = (_x: number, z: number) => z < -1;
    const step = walkStep({ x: 0, z: -0.9 }, 0, 1, 1, 1, wall);
    expect(step.z).toBeCloseTo(-0.9);
    expect(step.x).toBeGreaterThan(0.5);
  });

  it('stays put when every way is shut', () => {
    const from = { x: 0, z: 0 };
    expect(walkStep(from, 0, 1, 0, 1, () => true)).toBe(from);
  });
});

describe('nearestFreePlace', () => {
  it('moves a person out of the aircraft to the nearest clear floor', () => {
    const space = hallWithWing(1.5);
    const blocked = (x: number, z: number) => space.blocked(x, z, WALKER.headroom);
    const place = nearestFreePlace({ x: 0, z: -1.9 }, blocked, 10);
    expect(blocked(place.x, place.z)).toBe(false);
    expect(Math.hypot(place.x, place.z + 1.9)).toBeLessThanOrEqual(1);
  });
});

describe('offGround', () => {
  const apron = { doorLeft: -10, doorRight: 10, open: true, wall: 4, reach: 100, halfWidth: 60 };
  const ground = { halfWidth: 40, halfDepth: 40, apron };

  it('keeps a person inside the walls of a hall with no apron', () => {
    expect(offGround({ halfWidth: 40, halfDepth: 40 }, 0, 39)).toBe(false);
    expect(offGround({ halfWidth: 40, halfDepth: 40 }, 0, -41)).toBe(true);
  });

  it('lets a person out through the open doorway and nowhere else along the wall', () => {
    expect(offGround(ground, 0, -42)).toBe(false);
    expect(offGround(ground, 20, -42)).toBe(true);
    expect(offGround({ ...ground, apron: { ...apron, open: false } }, 0, -42)).toBe(true);
  });

  it('gives the apron in front of the door, as far as it reaches', () => {
    expect(offGround(ground, 55, -60)).toBe(false);
    expect(offGround(ground, 65, -60)).toBe(true);
    expect(offGround(ground, 0, -141)).toBe(true);
    // Not round the side of the hangar.
    expect(offGround(ground, 55, 0)).toBe(true);
  });
});

describe('keyTurn', () => {
  it('turns a quarter turn to the right in the time set, and to the left the other way', () => {
    expect(keyTurn(0, 1, QUARTER_TURN_S, 1, false)).toBeCloseTo(-Math.PI / 2);
    expect(keyTurn(0, -1, QUARTER_TURN_S, 1, false)).toBeCloseTo(Math.PI / 2);
  });

  it('turns twice as fast with Shift, and slower zoomed in', () => {
    expect(keyTurn(0, 1, QUARTER_TURN_S, 1, true)).toBeCloseTo(-Math.PI);
    expect(keyTurn(0, 1, QUARTER_TURN_S, 0.5, false)).toBeCloseTo(-Math.PI / 4);
    expect(keyTurn(0, 1, QUARTER_TURN_S, 3, false)).toBeCloseTo(-Math.PI / 2);
  });

  it('stays put with no key held', () => {
    expect(keyTurn(1.2, 0, 1, 1, false)).toBe(1.2);
  });
});
