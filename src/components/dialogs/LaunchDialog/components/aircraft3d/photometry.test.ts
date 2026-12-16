import { describe, expect, it } from 'vitest';
import {
  SCENE_PER_NIT,
  candelaInScene,
  intensityColor,
  lampDisc,
  lampLuminance,
  spotCone,
} from './photometry';

const luma = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('lampLuminance', () => {
  it('gives the eye the lamp candela whatever size the disc is drawn', () => {
    for (const radius of [0.05, 0.1, 0.4]) {
      const given = lampLuminance(20, radius) * Math.PI * radius * radius;
      expect(given).toBeCloseTo(candelaInScene(20), 9);
    }
  });

  it('draws a lamp smaller than a pixel a pixel across, still at its candela', () => {
    const radius = lampDisc(0.05, 0.2);
    expect(radius).toBe(0.2);
    expect(lampLuminance(20, radius) * Math.PI * radius ** 2).toBeCloseTo(candelaInScene(20), 9);
  });
});

describe('intensityColor', () => {
  it('carries the candela in how bright the colour looks', () => {
    const green = intensityColor([0.05, 1, 0.2], 20);
    expect(luma(green)).toBeCloseTo(20 * SCENE_PER_NIT, 9);
    expect(green[1] / green[0]).toBeCloseTo(20);
  });
});

describe('spotCone', () => {
  it('fades the beam out at the half angle its lamp states', () => {
    const { angle, coneCos, penumbraCos } = spotCone(Math.cos(0.3));
    expect(angle).toBeCloseTo(0.3);
    expect(coneCos).toBeCloseTo(Math.cos(0.3));
    expect(penumbraCos).toBeGreaterThan(coneCos);
  });

  it('keeps a lamp that lights a half sphere to what three.js can draw', () => {
    expect(spotCone(0).angle).toBeLessThan(Math.PI / 2);
  });
});
