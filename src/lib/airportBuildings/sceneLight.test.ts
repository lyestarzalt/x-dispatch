import { describe, expect, it } from 'vitest';
import { sceneLight } from './sceneLight';

// Algiers (DAAG), 21 June 2026: the sun is due south and high at 11:50 UTC, and down at 23:00.
const DAAG = [36.69, 3.21] as const;
const NOON = Date.UTC(2026, 5, 21, 11, 50);
const MIDNIGHT = Date.UTC(2026, 5, 21, 23, 0);

describe('sceneLight', () => {
  it('lights the buildings from the sun by day', () => {
    const light = sceneLight(NOON, ...DAAG);
    expect(light.night).toBe(0);
    expect(light.sunIntensity).toBeGreaterThan(1);
    expect(light.ambientColor).toBe('#ffffff');
    const [x, y, z] = light.sunDirection;
    // High in the south: mostly up, leaning south (+z), hardly east or west.
    expect(y).toBeGreaterThan(0.9);
    expect(z).toBeGreaterThan(0);
    expect(Math.abs(x)).toBeLessThan(0.1);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
  });

  it('turns the sun off and the night on after dark', () => {
    const light = sceneLight(MIDNIGHT, ...DAAG);
    expect(light.night).toBe(1);
    expect(light.sunIntensity).toBe(0);
    expect(light.ambientIntensity).toBeLessThan(0.5);
    expect(light.ambientColor).toBe('#8096cd');
    // The direction stays above the ground though the sun is not.
    expect(light.sunDirection[1]).toBeGreaterThan(0);
  });
});
