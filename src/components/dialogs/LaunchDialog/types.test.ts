import { describe, expect, it } from 'vitest';
import type { Aircraft } from '@/types/aircraft';
import { isForOlderXPlane } from './types';

const saved = (xplaneVersion: number | null) => ({ xplaneVersion }) as Aircraft;

describe('isForOlderXPlane (GitHub #72)', () => {
  it('is true for an aircraft Plane Maker 11 or earlier saved', () => {
    expect(isForOlderXPlane(saved(11))).toBe(true);
    expect(isForOlderXPlane(saved(10))).toBe(true);
  });

  it('is false for X-Plane 12 and later', () => {
    expect(isForOlderXPlane(saved(12))).toBe(false);
    expect(isForOlderXPlane(saved(13))).toBe(false);
  });

  it('is false when the file does not say, so nothing is hidden on a guess', () => {
    expect(isForOlderXPlane(saved(null))).toBe(false);
  });
});
