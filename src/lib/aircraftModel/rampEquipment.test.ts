import { describe, expect, it } from 'vitest';
import { type ParkedShape, isRampPlacementList, planRampEquipment } from './rampEquipment';

// A C172 parked with its nose at z = -50.
const cessna: ParkedShape = {
  noseZ: -50,
  tailZ: -41.7,
  span: 11,
  wingtipZ: -46.9,
  halfWidth: 0.55,
};

// An A330-300 with its nose at z = -90.
const a330: ParkedShape = {
  noseZ: -90,
  tailZ: -26.3,
  span: 60.3,
  wingtipZ: -50,
  halfWidth: 2.82,
};

describe('planRampEquipment', () => {
  it('leaves a light aircraft alone', () => {
    expect(planRampEquipment(cessna)).toEqual([]);
  });

  it('services an airliner: tug, power, cones, stairs, belt loader and carts', () => {
    const pieces = planRampEquipment(a330);
    const count = (kind: string) => pieces.filter((piece) => piece.kind === kind).length;
    expect(count('cone')).toBe(3);
    expect(count('baggageCart')).toBe(2);
    const tug = pieces.find((piece) => piece.kind === 'tug');
    expect(tug).toEqual({ kind: 'tug', x: 0, z: -90 - 2 - 5.25, heading: 180 });
    const cones = pieces.filter((piece) => piece.kind === 'cone');
    expect(cones[0]?.x).toBeCloseTo(-31.35, 6);
    expect(cones[1]?.x).toBeCloseTo(31.35, 6);
    expect(cones[2]?.x).toBe(0);
    const stairs = pieces.find((piece) => piece.kind === 'stairs');
    // On the left, by the front door.
    expect(stairs?.x).toBeCloseTo(-5.82, 6);
    expect(stairs?.z).toBeCloseTo(-90 + 0.12 * 63.7, 6);
  });
});

describe('isRampPlacementList', () => {
  it('takes only placements of the listed equipment, with finite numbers', () => {
    expect(isRampPlacementList(planRampEquipment(a330))).toBe(true);
    expect(isRampPlacementList([{ kind: 'cone', x: 0, z: 0, heading: 0 }])).toBe(true);
    expect(isRampPlacementList([{ kind: '../../etc', x: 0, z: 0, heading: 0 }])).toBe(false);
    expect(isRampPlacementList([{ kind: 'cone', x: Number.NaN, z: 0, heading: 0 }])).toBe(false);
    expect(isRampPlacementList([{ kind: 'toString', x: 0, z: 0, heading: 0 }])).toBe(false);
    expect(isRampPlacementList('cone')).toBe(false);
  });
});
