import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { blurWidthPx, focusDistance, lensRadius, throughLens } from './lens';
import { rampStandZ } from './ramp';

function seen(camera: PerspectiveCamera, x: number, y: number, ahead: number): Vector3 {
  return new Vector3(x, y, -ahead).applyMatrix4(camera.projectionMatrix);
}

describe('throughLens', () => {
  it('keeps what is in focus where it was, from any point of the lens', () => {
    const camera = new PerspectiveCamera(30, 1.5, 0.5, 500);
    const before = seen(camera, 2, 1, 20);
    throughLens(camera, 0.03, -0.02, 20);
    const after = seen(camera, 2, 1, 20);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('moves what is nearer one way and what is farther the other', () => {
    const camera = new PerspectiveCamera(30, 1.5, 0.5, 500);
    const near = seen(camera, 0, 0, 5).x;
    const far = seen(camera, 0, 0, 80).x;
    throughLens(camera, 0.03, 0, 20);
    expect(seen(camera, 0, 0, 5).x).toBeLessThan(near);
    expect(seen(camera, 0, 0, 80).x).toBeGreaterThan(far);
  });

  it('is undone when the camera works its projection out again', () => {
    const camera = new PerspectiveCamera(30, 1.5, 0.5, 500);
    const before = camera.projectionMatrix.clone();
    throughLens(camera, 0.03, 0.01, 20);
    camera.updateProjectionMatrix();
    expect(camera.projectionMatrix.equals(before)).toBe(true);
  });
});

describe('lensRadius', () => {
  it('is the opening of the lens that has this field of view, at f/1.4', () => {
    // 85 mm on 35 mm film sees 16.1 degrees top to bottom; 24 mm sees 53.1.
    expect(lensRadius(16.07)).toBeCloseTo(0.085 / 2.8, 3);
    expect(lensRadius(53.13)).toBeCloseTo(0.024 / 2.8, 3);
  });
});

describe('blurWidthPx', () => {
  it('is nothing at the focus and grows nearer and farther', () => {
    expect(blurWidthPx(0.01, 5, 5, 40, 1000)).toBe(0);
    expect(blurWidthPx(0.01, 5, 1, 40, 1000)).toBeGreaterThan(blurWidthPx(0.01, 5, 2, 40, 1000));
    expect(blurWidthPx(0.01, 5, Infinity, 40, 1000)).toBeGreaterThan(
      blurWidthPx(0.01, 5, 10, 40, 1000)
    );
  });

  it('is how far the two edges of the lens move a point apart in the picture', () => {
    const camera = new PerspectiveCamera(40, 1.5, 0.1, 500);
    const heightPx = 1000;
    const at = (x: number) => {
      camera.updateProjectionMatrix();
      throughLens(camera, x, 0, 5);
      return (seen(camera, 0, 0, 1).x * heightPx * 1.5) / 2;
    };
    expect(blurWidthPx(0.01, 5, 1, 40, heightPx)).toBeCloseTo(Math.abs(at(0.01) - at(-0.01)), 3);
  });
});

describe('focusDistance', () => {
  it('focuses on the aircraft where it stands, out on the ramp as in the hall', () => {
    // A Cessna 172 (8.3 m long, 11 m span, 2.7 m high) parked on the ramp before a hall whose
    // door is 25 m from its middle, seen from 6 m in front of its nose.
    const standZ = rampStandZ(25, 8.3, 11);
    const targetY = 2.7 * 0.3;
    const camera = new Vector3(0, 1.7, standZ - 8.3 / 2 - 6);
    const toAircraft = camera.distanceTo(new Vector3(0, targetY, standZ));
    expect(focusDistance(camera, targetY, standZ)).toBeCloseTo(toAircraft, 6);
    expect(focusDistance(camera, targetY, 0)).toBeCloseTo(
      camera.distanceTo(new Vector3(0, targetY, 0)),
      6
    );
  });
});
