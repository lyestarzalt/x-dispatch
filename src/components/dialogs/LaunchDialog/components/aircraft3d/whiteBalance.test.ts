import { describe, expect, it } from 'vitest';
import { luminance } from './metering';
import { nitsInScene } from './photometry';
import { adaptation, setWhiteBalance, whiteBalance, whiteBalanceGains } from './whiteBalance';

describe('white balance', () => {
  it('adapts nearly fully in daylight and less by lamplight', () => {
    expect(adaptation(5000)).toBeGreaterThan(0.99);
    expect(adaptation(100)).toBeCloseTo(0.941, 2);
    expect(adaptation(1)).toBeCloseTo(0.826, 2);
  });

  it('leaves a white light alone, and the dark', () => {
    expect(whiteBalanceGains([2, 2, 2])).toEqual([1, 1, 1]);
    expect(whiteBalanceGains([0, 0, 0])).toEqual([1, 1, 1]);
  });

  it('takes the blue of a clear sky for white, keeping its brightness', () => {
    // The low sky of a clear noon, about 6400 cd/m2.
    const sky: [number, number, number] = [0.43, 0.7, 1].map((v) => nitsInScene(v * 9670)) as [
      number,
      number,
      number,
    ];
    const gains = whiteBalanceGains(sky);
    const balanced = sky.map((v, i) => v * (gains[i] ?? 1)) as [number, number, number];
    expect(luminance(balanced)).toBeCloseTo(luminance(sky), 6);
    expect(balanced[0] / balanced[1]).toBeCloseTo(1, 1);
    expect(balanced[2] / balanced[1]).toBeCloseTo(1, 1);
    expect(gains[0]).toBeGreaterThan(1);
    expect(gains[2]).toBeLessThan(1);
  });

  it('keeps some of a dim lamp in the picture, and never pushes a colour past its limit', () => {
    const lamp: [number, number, number] = [nitsInScene(2), nitsInScene(1), nitsInScene(0.4)];
    const gains = whiteBalanceGains(lamp);
    const balanced = lamp.map((v, i) => v * (gains[i] ?? 1));
    expect(balanced[0]).toBeGreaterThan(balanced[2] ?? 0);
    expect(whiteBalanceGains([1, 0, 0]).every((gain) => gain >= 0.25 && gain <= 4)).toBe(true);
  });

  it('is shared until it is reset', () => {
    setWhiteBalance([0.43, 0.7, 1]);
    expect(whiteBalance()[2]).toBeLessThan(1);
    setWhiteBalance(null);
    expect(whiteBalance()).toEqual([1, 1, 1]);
  });
});
