import { describe, expect, it } from 'vitest';
import { acfPoint, pitchUp, strutCompressionAtRest } from './stance';

describe('strutCompressionAtRest', () => {
  it('stands the gear that reaches least far on the floor and compresses the others to it', () => {
    // Nose wheel 1.0 m under the datum, main wheels 1.2 m: the mains give 0.2 m.
    const feet = [
      { gear: 0, lowestY: -1, travel: 0.3 },
      { gear: 1, lowestY: -1.2, travel: 0.3 },
      { gear: 2, lowestY: -1.2, travel: 0.3 },
    ];
    const given = strutCompressionAtRest(feet, null, 0);
    expect(given[0]).toBeCloseTo(0);
    expect(given[1]).toBeCloseTo(0.2);
    expect(given[2]).toBeCloseTo(0.2);
  });

  it('never pushes a strut past its travel: the floor stays under the wheel instead', () => {
    const feet = [
      { gear: 0, lowestY: -1, travel: 0.3 },
      { gear: 1, lowestY: -1.2, travel: 0.05 },
    ];
    expect(strutCompressionAtRest(feet, null, 0)[1]).toBeCloseTo(0.05);
  });

  it('never raises the floor into the airframe', () => {
    // A tail skid, part of the airframe, hangs lower than the nose wheel reaches.
    const feet = [
      { gear: 0, lowestY: -1, travel: 0.3 },
      { gear: 1, lowestY: -1.2, travel: 0.3 },
    ];
    expect(strutCompressionAtRest(feet, -1.1, 0)[1]).toBeCloseTo(0.1);
  });

  it('gives more strut for the same height when the aircraft is pitched', () => {
    const feet = [
      { gear: 0, lowestY: -1, travel: 0.5 },
      { gear: 1, lowestY: -1.2, travel: 0.5 },
    ];
    expect(strutCompressionAtRest(feet, null, 14)[1]).toBeCloseTo(
      0.2 / Math.cos((14 * Math.PI) / 180)
    );
  });

  it('gives nothing to an aircraft whose model has no strut to compress', () => {
    expect(strutCompressionAtRest([], -1, 2)).toEqual([]);
  });
});

describe('pitchUp', () => {
  it('raises the nose, which points along negative z', () => {
    const nose = new Float32Array([0, 0, -10]);
    const up = new Float32Array([0, 1, 0]);
    pitchUp(nose, up, 10);
    expect(nose[1]).toBeCloseTo(10 * Math.sin((10 * Math.PI) / 180));
    expect(nose[2]).toBeCloseTo(-10 * Math.cos((10 * Math.PI) / 180));
    expect(up[2]).toBeCloseTo(Math.sin((10 * Math.PI) / 180));
  });
});

describe('acfPoint', () => {
  it('turns feet right, up and aft of the reference point into the model space, pitched', () => {
    // The 172's pilot station, three and a third feet aft, at rest 2.44° nose up.
    const [x, y, z] = acfPoint([-0.853, 0.3, 3.346], 2.44);
    expect(x).toBeCloseTo(-0.26, 2);
    expect(y).toBeCloseTo(0.3 * 0.3048 * Math.cos(0.0426) - 3.346 * 0.3048 * Math.sin(0.0426), 3);
    expect(z).toBeCloseTo(0.3 * 0.3048 * Math.sin(0.0426) + 3.346 * 0.3048 * Math.cos(0.0426), 3);
  });
});
