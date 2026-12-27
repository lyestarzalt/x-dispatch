import { describe, expect, it } from 'vitest';
import type { Obj8Mesh, Obj8Model } from '@/lib/aircraftModel/obj8';
import {
  type GroundPoint,
  convexHull,
  mergeFootprints,
  objectFootprint,
  placeHull,
  ringArea,
  ringInMetres,
  simplifyHull,
  turned,
} from './footprint';

function mesh(corners: [number, number, number][], draped = false): Obj8Mesh {
  return { positions: new Float32Array(corners.flat()), draped } as Obj8Mesh;
}

/** A 20 m by 10 m box, 8 m tall, with a painted pad around it. */
const HANGAR = {
  meshes: [
    mesh([
      [-10, 0, -5],
      [10, 0, -5],
      [10, 8, 5],
      [-10, 8, 5],
      [0, 4, 0],
    ]),
    mesh(
      [
        [-40, 0, -40],
        [40, 0, -40],
        [40, 0, 40],
      ],
      true
    ),
  ],
} as Obj8Model;

describe('convexHull', () => {
  it('keeps the outer corners and drops what lies inside', () => {
    const hull = convexHull([
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
      [2, 1],
      [1, 2],
    ]);
    expect(hull).toHaveLength(4);
    expect(ringArea(hull)).toBeCloseTo(12);
  });
});

describe('simplifyHull', () => {
  it('drops corners that do not turn the outline', () => {
    const hull: GroundPoint[] = [
      [0, 0],
      [5, 0.01],
      [10, 0],
      [10.01, 5],
      [10, 10],
      [0, 10],
    ];
    expect(simplifyHull(hull, 0.25)).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
  });

  it('keeps a slow curve a curve', () => {
    const circle: GroundPoint[] = Array.from({ length: 360 }, (_, i) => [
      20 * Math.cos((i * Math.PI) / 180),
      20 * Math.sin((i * Math.PI) / 180),
    ]);
    const simplified = simplifyHull(circle, 0.25);
    expect(simplified.length).toBeLessThan(60);
    // A 20 m circle covers 1257 m²; the outline may lose a little, never collapse.
    expect(ringArea(simplified)).toBeGreaterThan(1200);
  });
});

describe('objectFootprint', () => {
  it('measures what stands, not what is painted on the ground', () => {
    const footprint = objectFootprint(HANGAR);
    expect(footprint?.heightM).toBe(8);
    expect(ringArea(footprint?.hull ?? [])).toBeCloseTo(200);
  });

  it('is null for an object with nothing standing', () => {
    expect(objectFootprint({ meshes: [mesh([[0, 0, 0]], true)] } as Obj8Model)).toBeNull();
  });
});

describe('turned', () => {
  it('turns clockwise from north, with OBJ8 z running south', () => {
    // The object's own north (-z), facing east, points east.
    const [east, north] = turned([0, -1], 90);
    expect(east).toBeCloseTo(1);
    expect(north).toBeCloseTo(0);
    // Its right-hand side (+x), facing east, points south.
    const [east2, north2] = turned([1, 0], 90);
    expect(east2).toBeCloseTo(0);
    expect(north2).toBeCloseTo(-1);
  });
});

describe('placeHull', () => {
  it('sets a hull down at a position, facing its heading', () => {
    const footprint = objectFootprint(HANGAR);
    const placed = placeHull(footprint?.hull ?? [], 5.2, 43.4, 90);
    // Same area on the map as in the model.
    expect(ringArea(ringInMetres(placed))).toBeCloseTo(200, 0);
    // Facing east, the 20 m side runs north-south: about 0.00018 degrees of latitude.
    const lats = placed.map((corner) => corner[1]);
    expect((Math.max(...lats) - Math.min(...lats)) * 111_320).toBeCloseTo(20, 0);
  });
});

describe('mergeFootprints', () => {
  it('covers every part and stands as tall as the highest', () => {
    const box = objectFootprint(HANGAR);
    if (!box) throw new Error('no footprint');
    const merged = mergeFootprints([
      { footprint: box, x: 0, z: 0, raised: 0, heading: 0 },
      { footprint: box, x: 20, z: 0, raised: 3, heading: 0 },
    ]);
    expect(merged?.heightM).toBe(11);
    expect(ringArea(merged?.hull ?? [])).toBeCloseTo(400);
  });

  it('is null with no parts', () => {
    expect(mergeFootprints([])).toBeNull();
  });
});
