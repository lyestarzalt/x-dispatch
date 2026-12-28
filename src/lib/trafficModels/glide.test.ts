import { describe, expect, it } from 'vitest';
import { distanceNm } from '@/lib/utils/geomath';
import { GLIDE_MAX_MS, glidedPosition, motionOf, sameReport } from './glide';

const report = (latitude: number, longitude: number, heading: number, groundspeedKts: number) => ({
  latitude,
  longitude,
  heading,
  groundspeedKts,
  atMs: 1_000_000,
});

describe('motionOf', () => {
  it('carries an aircraft along its heading at its ground speed', () => {
    const motion = motionOf(null, report(51.47, -0.45, 270, 140));
    expect(motion.track).toBe(270);
    expect(motion.speedMps).toBeCloseTo(72.02, 1);
  });

  it('keeps a standing aircraft where it is', () => {
    expect(motionOf(null, report(51.47, -0.45, 90, 0)).speedMps).toBe(0);
  });

  it('carries a pushback tail first', () => {
    // Nose to the north, and 20 m further south than the report before.
    const before = report(51.4702, -0.45, 360, 3);
    const now = report(51.47, -0.45, 360, 3);
    expect(motionOf(before, now).track).toBe(180);
  });

  it('goes by the heading in a turn, the move since the last report being behind it', () => {
    const before = report(51.47, -0.46, 90, 15);
    const now = report(51.47, -0.459, 140, 15);
    expect(motionOf(before, now).track).toBe(140);
  });
});

describe('glidedPosition', () => {
  const at = report(51.47, -0.45, 90, 120);
  const motion = motionOf(null, at);

  it('is the reported place at the moment of the report', () => {
    expect(glidedPosition(at, motion, at.atMs)).toEqual({ latitude: 51.47, longitude: -0.45 });
  });

  it('is a third of a mile on after ten seconds at 120 kt', () => {
    const later = glidedPosition(at, motion, at.atMs + 10_000);
    expect(distanceNm(51.47, -0.45, later.latitude, later.longitude)).toBeCloseTo(1 / 3, 2);
    expect(later.longitude).toBeGreaterThan(-0.45);
  });

  it('stops when no report has come for too long', () => {
    expect(glidedPosition(at, motion, at.atMs + 10 * GLIDE_MAX_MS)).toEqual(
      glidedPosition(at, motion, at.atMs + GLIDE_MAX_MS)
    );
  });
});

describe('sameReport', () => {
  it('ignores when the report arrived', () => {
    expect(sameReport(report(1, 2, 3, 4), { ...report(1, 2, 3, 4), atMs: 5 })).toBe(true);
    expect(sameReport(report(1, 2, 3, 4), report(1, 2, 3, 5))).toBe(false);
  });
});
