import { describe, expect, it } from 'vitest';
import { parsePaintedLine, parsePavement } from './loadApronScenery';

describe('parsePavement', () => {
  it("reads the texture and the tile's size from X-Plane's concrete_1a.pol", () => {
    const pol = [
      'A',
      '850',
      'DRAPED_POLYGON',
      'LAYER_GROUP runways +1',
      'TEXTURE ../textures/concrete_1a_ALB.png',
      'TEXTURE_NORMAL 1.0 ../textures/concrete_1a_NML.png',
      'SURFACE concrete',
      'SCALE 22 44',
    ].join('\n');
    expect(parsePavement(pol)).toEqual({
      texture: '../textures/concrete_1a_ALB.png',
      tile: [22, 44],
    });
  });

  it('gives nothing for a file with no size', () => {
    expect(parsePavement('TEXTURE a.png')).toBeNull();
  });
});

describe('parsePaintedLine', () => {
  it("finds the paint's strip in X-Plane's 1_single_taxi.lin", () => {
    const lin = [
      'A',
      '850',
      'LINE_PAINT',
      'TEXTURE taxilines.png',
      'TEXTURE_NORMAL 3.0 taxilines_NML.png',
      'TEX_WIDTH 1024',
      'SCALE 12 3',
      'S_OFFSET 0\t46\t54\t62',
      'MIRROR',
    ].join('\n');
    expect(parsePaintedLine(lin)).toEqual({
      texture: 'taxilines.png',
      left: 46 / 1024,
      right: 62 / 1024,
      covers: [12, 3],
    });
  });

  it('gives nothing for a file with no strip', () => {
    expect(parsePaintedLine('TEXTURE a.png\nSCALE 12 3')).toBeNull();
  });
});
