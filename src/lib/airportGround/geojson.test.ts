import { describe, expect, it } from 'vitest';
import { groundGeoJSON } from './geojson';
import { polTexture } from './loadAirportGround';

describe('groundGeoJSON', () => {
  const ring: [number, number][] = [
    [-7.97, 37.01],
    [-7.96, 37.01],
    [-7.96, 37.02],
    [-7.97, 37.01],
  ];

  it('gives pavement its surface code and paint its colour name, holes after the outline', () => {
    const hole: [number, number][] = [
      [-7.965, 37.012],
      [-7.962, 37.012],
      [-7.962, 37.015],
      [-7.965, 37.012],
    ];
    const { features } = groundGeoJSON([
      { coordinates: ring, holes: [hole], look: { kind: 'surface', surface: 33 } },
      { coordinates: ring, look: { kind: 'paint', paint: 'red', hatched: true } },
      { coordinates: ring, look: { kind: 'color', color: '#606468' } },
    ]);
    expect(features.map((f) => f.properties)).toEqual([
      { surface: 33, hatched: false },
      { paint: 'red', hatched: true },
      { color: '#606468', hatched: false },
    ]);
    expect(features[0]?.geometry.coordinates).toEqual([ring, hole]);
  });
});

describe('polTexture', () => {
  it('finds the picture a .pol file tiles, wrapped or not', () => {
    expect(polTexture('A\n850\nDRAPED_POLYGON\n\nTEXTURE apron_1.png\nSCALE 25 25\n')).toBe(
      'apron_1.png'
    );
    expect(polTexture('A\r\n850\r\nDRAPED_POLYGON\r\nTEXTURE_NOWRAP ../ortho/a.dds\r\n')).toBe(
      '../ortho/a.dds'
    );
  });

  it('gives nothing for a file that names no picture', () => {
    expect(polTexture('A\n850\nDRAPED_POLYGON\nSCALE 25 25\n')).toBeNull();
  });
});
