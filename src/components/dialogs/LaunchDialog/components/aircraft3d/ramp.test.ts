import { describe, expect, it } from 'vitest';
import {
  parkedShape,
  rampCameraReach,
  rampClearGround,
  rampLightBox,
  rampStandZ,
  shadowDepth,
} from './ramp';

describe('rampStandZ', () => {
  it('parks the tail clear of the door, farther for a larger aircraft', () => {
    // A C172 (8.3 m long, 11 m span) in front of a hall 50 m deep.
    expect(rampStandZ(25, 8.3, 11)).toBeCloseTo(-(25 + 8 + 4.15), 6);
    // An A330-300 (63.7 m long, 60.3 m span): its tail 19 m from the door.
    expect(rampStandZ(25, 63.7, 63.7)).toBeCloseTo(-(25 + 19.11 + 31.85), 6);
  });
});

describe('rampLightBox', () => {
  it('runs from the back of the hall to past the nose, as wide as the wings', () => {
    const box = rampLightBox({ width: 40, depth: 50, height: 15 }, -60, 40, 50);
    // Back wall at +25, nose at -80, six metres more.
    expect(box.depth).toBeCloseTo(25 + 86, 6);
    expect(box.middleZ).toBeCloseTo((25 - 86) / 2, 6);
    expect(box.width).toBe(62);
    expect(box.height).toBe(15);
  });
});

describe('rampClearGround', () => {
  it('keeps the apron clear from the door to past the nose and wingtips', () => {
    // Door at z = -25, aircraft 40 m long with its middle at -60 and 50 m of span.
    expect(rampClearGround(-25, -60, 40, 50)).toEqual({
      minX: -30,
      maxX: 30,
      minZ: -60 - 20 - 5 + 25,
      maxZ: 0,
    });
  });
});

describe('rampCameraReach', () => {
  it('stops the camera short of the hangar wall behind the tail, and nowhere else', () => {
    // Turning about z = -60, the door at -25: the wall stands at -26.
    expect(rampCameraReach({ z: 1 }, -60, 25, 100)).toBeCloseTo(34, 6);
    expect(rampCameraReach({ z: 0.5 }, -60, 25, 100)).toBeCloseTo(68, 6);
    expect(rampCameraReach({ z: -1 }, -60, 25, 100)).toBe(100);
    expect(rampCameraReach({ z: 0 }, -60, 25, 100)).toBe(100);
  });
});

describe('shadowDepth', () => {
  it("takes away the sun's share of the light on the ground", () => {
    expect(shadowDepth(3, 1, 1)).toBeCloseTo(0.75, 6);
    expect(shadowDepth(3, 0.5, 1.5)).toBeCloseTo(0.5, 6);
  });

  it('is nothing with the sun down or hidden', () => {
    expect(shadowDepth(3, -0.2, 1)).toBe(0);
    expect(shadowDepth(0, 1, 1)).toBe(0);
    expect(shadowDepth(0, 1, 0)).toBe(0);
  });
});

describe('parkedShape', () => {
  it('finds the ends, the wingtips and the fuselage width', () => {
    const corners: number[] = [];
    const add = (x: number, y: number, z: number) => corners.push(x, y, z);
    // Fuselage from z -5 (nose) to 5 (tail), 1 m either side, from 0.8 m up.
    for (let z = -5; z <= 5; z += 0.25) {
      add(-1, 0.8, z);
      add(1, 0.8, z);
      add(0, 2, z);
    }
    // Wings out to x = +-6 at z = -1.
    add(-6, 1.5, -1);
    add(6, 1.5, -1);
    // The gear, low down, is no part of the width.
    add(1.5, 0, 0);
    const shape = parkedShape(corners);
    expect(shape.noseZ).toBe(-5);
    expect(shape.tailZ).toBe(5);
    expect(shape.span).toBe(12);
    expect(shape.wingtipZ).toBeCloseTo(-1, 6);
    expect(shape.halfWidth).toBe(1);
  });
});
