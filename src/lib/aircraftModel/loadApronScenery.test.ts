import { describe, expect, it } from 'vitest';
import type { AircraftModelPart } from '@/types/aircraftModel';
import {
  anchorParts,
  parseDecalModulator,
  parsePaintedLine,
  parsePavement,
} from './loadApronScenery';

describe('anchorParts', () => {
  it("marks every corner of an object's parts with its middle and reach", () => {
    const part = (positions: number[]) =>
      ({ positions: new Float32Array(positions) }) as AircraftModelPart;
    // A tug from x 10 to 14 and z -40 to -37, in two meshes.
    const body = part([10, 0, -40, 14, 1, -40, 14, 2, -37]);
    const bar = part([12, 0, -39]);
    anchorParts([body, bar]);
    const reach = Math.hypot(4, 3) / 2;
    expect([...(body.anchors ?? [])]).toEqual([
      12,
      -38.5,
      reach,
      12,
      -38.5,
      reach,
      12,
      -38.5,
      reach,
    ]);
    expect([...(bar.anchors ?? [])]).toEqual([12, -38.5, reach]);
  });
});

describe('parsePavement', () => {
  it("reads the texture and the tile's size from X-Plane's concrete_1a.pol", () => {
    const pol = [
      'A',
      '850',
      'DRAPED_POLYGON',
      'LAYER_GROUP runways +1',
      'TEXTURE ../textures/concrete_1a_ALB.png',
      'TEXTURE_NORMAL 1.0 ../textures/concrete_1a_NML.png',
      'DECAL_LIB  lib/g10/decals/apt_concrete_1t.dcl',
      'SURFACE concrete',
      'SCALE 22 44',
    ].join('\n');
    expect(parsePavement(pol)).toEqual({
      texture: '../textures/concrete_1a_ALB.png',
      tile: [22, 44],
      decal: 'lib/g10/decals/apt_concrete_1t.dcl',
    });
  });

  it('gives nothing for a file with no size', () => {
    expect(parsePavement('TEXTURE a.png')).toBeNull();
  });
});

describe('parseDecalModulator', () => {
  it("reads the large-scale layer of X-Plane's apt_concrete_1t.dcl, not its grain", () => {
    const dcl = [
      'A',
      '1000',
      'DECAL',
      '# HF detail',
      'DECAL_PARAMS_PROJ\t3.0\t3.0\t0.0\t\t0.00\t0.00\t0.00\t0\t0\t0.0\t\t0.00\t0.00\t0.00\t0\t0\t0.75\t \ttextures/RGBA_asphalt_conc_1.png',
      '# LF modulator',
      'DECAL_PARAMS\t0.03125\t\t0.0\t\t0\t0\t0\t0\t0.0\t0.1\t\t0\t0\t0\t0\t0.0\t0.3\t \ttextures/RGBA_LF_concrete1.png',
    ].join('\n');
    // 0.03125 copies a metre: one copy covers 32 m.
    expect(parseDecalModulator(dcl)).toEqual({
      texture: 'textures/RGBA_LF_concrete1.png',
      tile: 32,
    });
  });

  it('gives nothing for a decal with only grain', () => {
    expect(parseDecalModulator('DECAL_PARAMS_PROJ 3.0 3.0 textures/a.png')).toBeNull();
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
