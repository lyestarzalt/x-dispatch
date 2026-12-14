import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { throughLens } from './lens';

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
