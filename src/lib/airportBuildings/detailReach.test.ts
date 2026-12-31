import { describe, expect, it } from 'vitest';
import {
  DETAIL_REACH,
  cameraDistancePx,
  cameraInScene,
  detailShown,
  nearestPlaceM,
} from './detailReach';

describe('cameraInScene', () => {
  it('stands straight above the point it looks at when the map is not tilted', () => {
    const camera = cameraInScene({ x: 100, z: -50 }, 800, 40, 0);
    expect(camera.x).toBeCloseTo(100, 6);
    expect(camera.y).toBeCloseTo(800, 6);
    expect(camera.z).toBeCloseTo(-50, 6);
  });

  it('stands back to the south when it looks north, tilted', () => {
    const camera = cameraInScene({ x: 0, z: 0 }, 1000, 0, 60);
    expect(camera.x).toBeCloseTo(0, 6);
    // z is south.
    expect(camera.z).toBeCloseTo(866.025, 3);
    expect(camera.y).toBeCloseTo(500, 6);
  });

  it('stands back to the west when it looks east', () => {
    const camera = cameraInScene({ x: 0, z: 0 }, 1000, 90, 30);
    expect(camera.x).toBeCloseTo(-500, 6);
    expect(camera.z).toBeCloseTo(0, 6);
  });
});

describe('nearestPlaceM', () => {
  it('measures to the nearest place, height included', () => {
    const places = Float32Array.from([0, 0, 0, 90, 300, 0, 400, 0, 30, 10, 40, 180]);
    expect(nearestPlaceM(places, { x: 0, y: 120, z: 0 })).toBeCloseTo(120, 6);
    expect(nearestPlaceM(places, { x: 300, y: 0, z: 400 })).toBe(0);
    expect(nearestPlaceM(new Float32Array(0), { x: 0, y: 0, z: 0 })).toBe(Infinity);
  });
});

describe('detailShown', () => {
  it("shows a jet bridge's close-up parts from two and a half times X-Plane's distance", () => {
    expect(detailShown(500, 500 * DETAIL_REACH - 1)).toBe(true);
    expect(detailShown(500, 500 * DETAIL_REACH)).toBe(false);
    expect(detailShown(500, Infinity)).toBe(false);
  });
});

describe('cameraDistancePx', () => {
  it("is one and a half view heights at the map's field of view", () => {
    // MapLibre's 36.87 degrees: half the height over tan(18.435 degrees), which is a third.
    expect(cameraDistancePx(900, 36.87)).toBeCloseTo(1350, 0);
  });
});
