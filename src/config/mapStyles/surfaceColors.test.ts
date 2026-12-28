import { describe, expect, it } from 'vitest';
import { SURFACE_TYPES, getSurfaceColor, surfaceColorExpression } from './surfaceColors';

/** How bright a `#rrggbb` grey is, 0 to 255. */
const brightness = (hex: string): number => parseInt(hex.slice(1, 3), 16);

describe('getSurfaceColor', () => {
  it('draws X-Plane 12 asphalt as asphalt', () => {
    // Tokyo Haneda (RJTT): runways and most pavement are code 35, near-black asphalt. It was
    // drawn as dry lakebed.
    expect(getSurfaceColor(35)).toBe('#303031');
    expect(getSurfaceColor(26)).toBe('#6c6c6b');
  });

  it('goes from light to dark across the asphalt shades', () => {
    const shades = [20, 1, 27, 31, 35].map((code) => brightness(getSurfaceColor(code)));
    expect(shades).toEqual([...shades].sort((a, b) => b - a));
  });

  it('goes from light to dark across the concrete shades, all lighter than dark asphalt', () => {
    const shades = [50, 2, 55].map((code) => brightness(getSurfaceColor(code)));
    expect(shades).toEqual([...shades].sort((a, b) => b - a));
    expect(Math.min(...shades)).toBeGreaterThan(brightness(getSurfaceColor(31)));
  });

  it('keeps soft surfaces and the transparent one', () => {
    expect(getSurfaceColor(3)).toBe('#585636');
    expect(getSurfaceColor(15)).toBe('transparent');
  });

  it('draws an unlisted code as plain asphalt', () => {
    expect(getSurfaceColor(99)).toBe(getSurfaceColor(1));
  });
});

describe('surfaceColorExpression', () => {
  it('has a colour for every code and a fallback', () => {
    const expression = surfaceColorExpression() as unknown[];
    expect(expression.length).toBe(2 + 2 * SURFACE_TYPES.length + 1);
    expect(expression[expression.indexOf(35) + 1]).toBe('#303031');
  });
});
