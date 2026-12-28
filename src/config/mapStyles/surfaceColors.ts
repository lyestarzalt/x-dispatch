import type { ExpressionSpecification } from 'maplibre-gl';
import { type SurfaceKind, pavementName, surfaceKind } from '@/lib/airports/surface';

/**
 * The colour each X-Plane pavement has as a whole: the average of its own colour texture
 * (`sim objects/apt_pavement/textures/<name>_ALB.dds`, X-Plane 12.4), so a surface on the map
 * has the shade it has in the sim.
 */
const PAVEMENT_COLORS: Readonly<Record<string, string>> = {
  asphalt_1a: '#848281',
  asphalt_1b: '#838180',
  asphalt_1c: '#817f7f',
  asphalt_1d: '#807d7d',
  asphalt_2a: '#6d6d6c',
  asphalt_2b: '#6d6d6c',
  asphalt_2c: '#6c6c6b',
  asphalt_2d: '#6a6b6a',
  asphalt_3a: '#5b5a56',
  asphalt_3b: '#5b5b57',
  asphalt_3c: '#5b5a56',
  asphalt_3d: '#5a5955',
  asphalt_4a: '#3e3f3e',
  asphalt_4b: '#3f4040',
  asphalt_4c: '#3e3f3f',
  asphalt_4d: '#3e403f',
  asphalt_5a: '#2e2f30',
  asphalt_5b: '#303031',
  asphalt_5c: '#313131',
  asphalt_5d: '#303030',
  concrete_1a: '#b6b5b2',
  concrete_1b: '#b1afaa',
  concrete_1c: '#b4b0a9',
  concrete_2a: '#94928f',
  concrete_2b: '#888684',
  concrete_2c: '#83817e',
  concrete_3a: '#807e78',
  concrete_3b: '#7c7a73',
  concrete_3c: '#686762',
};

/** The surfaces that are not asphalt or concrete, from X-Plane's runway textures for each. */
const SOFT_COLORS: Readonly<Partial<Record<SurfaceKind, string>>> = {
  grass: '#585636',
  dirt: '#8d8173',
  gravel: '#84837f',
  lakebed: '#a39378',
  snow: '#e8e7e9',
  // X-Plane draws no pavement for a water runway; this is the map's own blue.
  water: '#1e5799',
  transparent: 'transparent',
};

/** A code the specification does not list is drawn as plain asphalt. */
const UNKNOWN_SURFACE_COLOR = '#6d6d6c';

/** Every surface code of the apt.dat 12.00 specification. */
export const SURFACE_TYPES = [
  1, 2, 3, 4, 5, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  37, 38, 50, 51, 52, 53, 54, 55, 56, 57,
] as const;

export function getSurfaceColor(surfaceType: number): string {
  const pavement = pavementName(surfaceType);
  if (pavement) return PAVEMENT_COLORS[pavement] ?? UNKNOWN_SURFACE_COLOR;
  const kind = surfaceKind(surfaceType);
  return (kind && SOFT_COLORS[kind]) ?? UNKNOWN_SURFACE_COLOR;
}

/** A surface's outline: a little lighter than its fill. */
export function getSurfaceOutlineColor(surfaceType: number): string {
  const baseColor = getSurfaceColor(surfaceType);
  if (baseColor === 'transparent') return 'transparent';
  return lightenColor(baseColor, 15);
}

function lightenColor(hex: string, percent: number): string {
  const num = parseInt(hex.replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, (num >> 16) + amt);
  const G = Math.min(255, ((num >> 8) & 0x00ff) + amt);
  const B = Math.min(255, (num & 0x0000ff) + amt);
  return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
}

function matchSurface(colorOf: (code: number) => string): ExpressionSpecification {
  const expression: unknown[] = ['match', ['get', 'surface']];
  for (const code of SURFACE_TYPES) expression.push(code, colorOf(code));
  expression.push(colorOf(NaN));
  return expression as ExpressionSpecification;
}

/** The fill colour of a feature from its `surface` property (an apt.dat surface code). */
export function surfaceColorExpression(): ExpressionSpecification {
  return matchSurface(getSurfaceColor);
}

/** The outline colour of a feature from its `surface` property. */
export function surfaceOutlineColorExpression(): ExpressionSpecification {
  return matchSurface(getSurfaceOutlineColor);
}
