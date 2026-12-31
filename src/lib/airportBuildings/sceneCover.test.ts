import { Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { type DepthPicture, coveredPoints, onScreen, unpackDepth } from './sceneCover';

/** three.js's `packDepthToRGBA`, as bytes. */
function packDepth(v: number): [number, number, number, number] {
  if (v >= 1) return [255, 255, 255, 255];
  const scaled = v * 16777216;
  let whole = Math.floor(scaled);
  const a = scaled - whole;
  const b = (whole / 256) % 1;
  whole = Math.floor(whole / 256);
  const g = (whole / 256) % 1;
  whole = Math.floor(whole / 256);
  const up = 256 / 255;
  return [whole, g * up * 255, b * up * 255, a * 255].map((byte) => Math.round(byte)) as [
    number,
    number,
    number,
    number,
  ];
}

/** A camera 500 m south of the origin and 300 m up, looking at it. */
function view(): { matrix: number[]; eye: { x: number; y: number; z: number } } {
  const camera = new PerspectiveCamera(37, 1.5, 10, 20000);
  camera.position.set(0, 300, 500);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return { matrix: matrix.elements, eye: { x: 0, y: 300, z: 500 } };
}

/** A picture with one depth everywhere. */
function flat(depth: number): DepthPicture {
  const pixels = new Uint8Array(64 * 64 * 4);
  const bytes = packDepth(depth);
  for (let i = 0; i < pixels.length; i++) pixels[i] = bytes[i % 4] ?? 0;
  return { pixels, width: 64, height: 64 };
}

describe('unpackDepth', () => {
  it('reads back what three.js packs', () => {
    for (const depth of [0.001, 0.25, 0.987654, 0.9999]) {
      expect(unpackDepth(...packDepth(depth))).toBeCloseTo(depth, 5);
    }
    expect(unpackDepth(255, 255, 255, 255)).toBeCloseTo(1, 5);
  });
});

describe('coveredPoints', () => {
  const { matrix, eye } = view();
  const stand = { id: 7, x: 0, y: 0, z: 0 };

  it('leaves a point with nothing in front of it', () => {
    expect(coveredPoints([stand], flat(1), matrix, eye)).toEqual([]);
  });

  it('covers a point behind a building', () => {
    // A wall half way between the camera and the stand.
    const wall = onScreen(matrix, { x: 0, y: 150, z: 250 });
    expect(coveredPoints([stand], flat(wall?.depth ?? 0), matrix, eye)).toEqual([7]);
  });

  it('leaves a point at the foot of the wall it stands against', () => {
    // The wall is a metre nearer than the stand: within the margin.
    const share = 1 / Math.hypot(300, 500);
    const wall = onScreen(matrix, { x: 0, y: 300 * share, z: 500 * share });
    expect(coveredPoints([stand], flat(wall?.depth ?? 0), matrix, eye)).toEqual([]);
  });

  it('leaves a point that is off the screen or behind the camera', () => {
    const off = { id: 1, x: 5000, y: 0, z: 0 };
    const behind = { id: 2, x: 0, y: 0, z: 2000 };
    expect(coveredPoints([off, behind], flat(0), matrix, eye)).toEqual([]);
  });
});
