import { describe, expect, it } from 'vitest';
import {
  ancestorOf,
  looksLikePlaceholder,
  parseImageryRequest,
  withImageryFallback,
} from './imageryFallback';
import { tileUrlToStyle } from './tileUrlToStyle';

const ESRI =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

describe('withImageryFallback', () => {
  it('routes World Imagery through the protocol', () => {
    const style = withImageryFallback(tileUrlToStyle(ESRI));
    expect(typeof style === 'string' ? null : style.sources.raster).toMatchObject({
      tiles: [
        'esri-imagery://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
    });
  });

  it('leaves another raster basemap and a style address alone', () => {
    const osm = tileUrlToStyle('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(withImageryFallback(osm)).toEqual(osm);
    expect(withImageryFallback('https://tiles.openfreemap.org/styles/dark')).toBe(
      'https://tiles.openfreemap.org/styles/dark'
    );
  });
});

describe('parseImageryRequest', () => {
  it('reads the tile, which Esri writes row before column, and builds real addresses', () => {
    const request = parseImageryRequest(
      'esri-imagery://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/45000/40000'
    );
    expect(request?.tile).toEqual({ z: 17, x: 40000, y: 45000 });
    expect(request?.urlFor({ z: 16, x: 20000, y: 22500 })).toBe(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/16/22500/20000'
    );
  });

  it('gives null for anything else', () => {
    expect(parseImageryRequest('esri-imagery://server.arcgisonline.com/tile/a/b/c')).toBeNull();
  });
});

describe('ancestorOf', () => {
  it('finds the tile two zooms out and the sixteenth of it a tile is', () => {
    expect(ancestorOf({ z: 17, x: 40003, y: 45001 }, 2)).toEqual({
      tile: { z: 15, x: 10000, y: 11250 },
      left: 0.75,
      top: 0.25,
      side: 0.25,
    });
  });
});

describe('looksLikePlaceholder', () => {
  const pixels = (colours: [number, number, number][]) =>
    new Uint8ClampedArray(colours.flatMap(([r, g, b]) => [r, g, b, 255]));
  const grey: [number, number, number] = [204, 204, 204];

  it('knows the flat grey with a little white lettering in the middle', () => {
    const tile = Array.from({ length: 64 }, (_, i) =>
      i >= 26 && i <= 37 ? ([236, 236, 236] as [number, number, number]) : grey
    );
    expect(looksLikePlaceholder(pixels(tile))).toBe(true);
  });

  it('does not take dark sea or a grey roof among other things for it', () => {
    expect(looksLikePlaceholder(pixels(Array.from({ length: 64 }, () => [8, 14, 22])))).toBe(false);
    const mixed = Array.from({ length: 64 }, (_, i) =>
      i % 2 === 0 ? grey : ([90, 110, 70] as [number, number, number])
    );
    expect(looksLikePlaceholder(pixels(mixed))).toBe(false);
  });
});
