import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import {
  adapt,
  ev100,
  exposedLuminance,
  exposureFor,
  luminance,
  meanRadiance,
  meteredLuminance,
  pixelLuminances,
  settledExposure,
  subjectWeights,
} from './metering';
import { nitsInScene } from './photometry';

const half = (values: number[]) => Uint16Array.from(values.map((v) => DataUtils.toHalfFloat(v)));

describe('metering', () => {
  it('reads a pixel the buffer could not hold as the most it holds, never as no number', () => {
    const broken = new Uint16Array([
      0x7e00, 0x7e00, 0x7e00, 0x3c00, 0x7c00, 0x7c00, 0x7c00, 0x3c00,
    ]);
    const seen = pixelLuminances([broken]);
    expect(Array.from(seen)).toEqual([65504, 65504]);
    expect(Number.isFinite(settledExposure(seen, undefined, seen))).toBe(true);
  });

  it('averages half-float pixels, leaving alpha out', () => {
    const mean = meanRadiance(half([1, 0, 0, 1, 0, 0.5, 0, 1]));
    expect(mean[0]).toBeCloseTo(0.5, 3);
    expect(mean[1]).toBeCloseTo(0.25, 3);
    expect(mean[2]).toBe(0);
  });

  it('weighs green heaviest', () => {
    expect(luminance([0, 1, 0])).toBeGreaterThan(luminance([1, 0, 0]));
    expect(luminance([1, 1, 1])).toBeCloseTo(1, 6);
  });

  it('meters the plain mean, with what the sensor cannot hold counted as full', () => {
    const grey = half(Array.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 1 : 0.01)));
    const greySeen = pixelLuminances([grey]);
    expect(greySeen).toHaveLength(16);
    expect(meteredLuminance(greySeen, 1)).toBeCloseTo(0.01, 4);
    const lamp = pixelLuminances([half([20, 20, 20, 1]), grey]);
    // Nothing clipped at no exposure: all the lamp's light counts.
    expect(meteredLuminance(lamp, 0)).toBeCloseTo((20 + 16 * 0.01) / 17, 3);
    // At an exposure of 18 the sensor is full at 0.078: the lamp counts as that.
    expect(meteredLuminance(lamp, 18)).toBeCloseTo((0.078 + 16 * 0.01) / 17, 4);
  });

  it('settles where a lamp in view leaves the rest of the scene exposed as without it', () => {
    const hall = new Float32Array(1000).fill(nitsInScene(10));
    const withLamps = Float32Array.from(hall, (value, i) => (i < 4 ? nitsInScene(1e7) : value));
    const plain = settledExposure(hall);
    expect(plain * nitsInScene(10)).toBeCloseTo(0.18, 4);
    // Four pixels of lamp face in a thousand darken the picture by well under a stop.
    const lit = settledExposure(withLamps);
    expect(lit).toBeLessThan(plain);
    expect(Math.log2(plain / lit)).toBeLessThan(0.2);
  });

  it('meters the glare a lamp throws over the picture, as the sensor receives it', () => {
    // A landing light facing the camera in a dark hall: four pixels of lamp in a thousand.
    const hall = new Float32Array(1000).fill(nitsInScene(1));
    const withLamp = Float32Array.from(hall, (value, i) => (i < 4 ? nitsInScene(1e7) : value));
    // The lens's glare as read back: 300 nits over the tenth of the picture round the lamp.
    const glare = Float32Array.from(hall, (_, i) => (i < 100 ? nitsInScene(300) : 0));
    expect(meteredLuminance(withLamp, 0, undefined, glare)).toBeCloseTo(
      meteredLuminance(withLamp, 0) + nitsInScene(30),
      6
    );
    const settled = settledExposure(withLamp, undefined, glare);
    // The glare counts in what the picture is exposed for: it comes out near middle grey.
    const reading = settled * meteredLuminance(withLamp, settled, undefined, glare);
    expect(reading).toBeCloseTo(0.18, 3);
    // Two stops under what the lamp's own face alone asks for.
    expect(Math.log2(settledExposure(withLamp) / settled)).toBeGreaterThan(1.9);
    // No glare read, no difference.
    expect(settledExposure(hall, undefined, new Float32Array(1000))).toBe(settledExposure(hall));
  });

  it('settles on a sunlit apron as on the plain mean when nothing is too bright', () => {
    const apron = Float32Array.from({ length: 100 }, (_, i) => nitsInScene(i % 2 ? 2500 : 4000));
    expect(settledExposure(apron)).toBeCloseTo(exposureFor(nitsInScene(3250)), 6);
  });

  it('brings any scene the camera can expose to middle grey', () => {
    // A hall lit to about 10 cd/m², and the apron at noon, about 3000.
    expect(exposureFor(nitsInScene(10)) * nitsInScene(10)).toBeCloseTo(0.18, 6);
    expect(exposureFor(nitsInScene(3000)) * nitsInScene(3000)).toBeCloseTo(0.18, 6);
  });

  it('draws night darker than the camera can make up for', () => {
    const night = nitsInScene(0.001);
    expect(exposureFor(night) * night).toBeLessThan(0.001);
    expect(exposureFor(0)).toBe(exposureFor(nitsInScene(0.5)));
  });

  it('adapts gradually and then lands on the goal', () => {
    const first = adapt(1, 2, 0.1);
    expect(first).toBeGreaterThan(1);
    expect(first).toBeLessThan(2);
    expect(adapt(1.999, 2, 0.1)).toBe(2);
  });

  it('adapts evenly in stops, up or down', () => {
    const up = Math.log2(adapt(1, 256, 0.3));
    const down = -Math.log2(adapt(256, 1, 0.3) / 256);
    expect(up).toBeCloseTo(down, 6);
  });

  it('reads an exposure back as the brightness it exposes for, and as EV at ISO 100', () => {
    expect(exposedLuminance(exposureFor(nitsInScene(4000)))).toBeCloseTo(4000, 6);
    // EV 0 is 0.125 cd/m² with the meter constant 12.5; each stop doubles it.
    expect(ev100(0.125)).toBeCloseTo(0, 9);
    expect(ev100(4000)).toBeCloseTo(Math.log2(32000), 9);
  });

  it('reads three quarters of its light off the subject, wherever it is in the frame', () => {
    // A dark subject in a corner against a bright surround.
    const without = new Float32Array(48 * 32).fill(10);
    const seen = without.slice();
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) seen[y * 48 + x] = 0.1;
    const weights = subjectWeights(seen, without);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 5);
    expect(weights[0]).toBeGreaterThan(10 * (weights[47] ?? 0));
    expect(meteredLuminance(seen, 0)).toBeGreaterThan(8);
    expect(meteredLuminance(seen, 0, weights)).toBeLessThan(3.5);
    expect(settledExposure(seen, weights)).toBeGreaterThan(2 * settledExposure(seen));
  });

  it('reads the whole frame alike with no subject in it', () => {
    const seen = new Float32Array(64).fill(2);
    const weights = subjectWeights(seen, seen);
    expect(weights[0]).toBeCloseTo(1 / 64, 8);
    expect(weights[63]).toBeCloseTo(1 / 64, 8);
  });

  it('settles with a lamp in the middle of the frame, however bright', () => {
    const seen = new Float32Array(48 * 32).fill(0.004);
    seen[16 * 48 + 24] = 60000;
    const weights = subjectWeights(seen, new Float32Array(48 * 32).fill(0.004));
    const settled = settledExposure(seen, weights);
    // At the exposure it settles on, the reading is middle grey.
    expect(settled * meteredLuminance(seen, settled, weights)).toBeCloseTo(0.18, 2);
  });
});
