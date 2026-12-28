/**
 * Esri's World Imagery answers a tile it does not have with a grey picture that says "Map data
 * not yet available", as an ordinary reply, so the map cannot tell and paints a field of them
 * (over open sea from about zoom 13, in remote places further in). The satellite basemap is
 * loaded through a protocol of its own that spots that picture and fills the tile from the
 * nearest lower zoom that has imagery, stretched. This file is the part with no browser in it.
 */
import type { StyleSpecification } from 'maplibre-gl';

export const IMAGERY_PROTOCOL = 'esri-imagery';
/** What marks a tile address as World Imagery's. */
const WORLD_IMAGERY = '/World_Imagery/MapServer/tile/';

/**
 * A raster basemap style with World Imagery routed through the fallback protocol; any other
 * style, or a style address, comes back as it is.
 */
export function withImageryFallback(
  style: StyleSpecification | string
): StyleSpecification | string {
  if (typeof style === 'string') return style;
  const sources = Object.fromEntries(
    Object.entries(style.sources).map(([name, source]) => {
      if (source.type !== 'raster' || !source.tiles) return [name, source];
      const tiles = source.tiles.map((url) =>
        url.startsWith('https://') && url.includes(WORLD_IMAGERY)
          ? `${IMAGERY_PROTOCOL}://${url.slice('https://'.length)}`
          : url
      );
      return [name, { ...source, tiles }];
    })
  );
  return { ...style, sources };
}

export interface TileAddress {
  z: number;
  x: number;
  y: number;
}

/**
 * Reads a tile request made through the protocol: the real address with the tile's numbers
 * taken out (Esri writes them `z/y/x`), and the numbers. Null for anything else.
 */
export function parseImageryRequest(
  url: string
): { tile: TileAddress; urlFor: (tile: TileAddress) => string } | null {
  const match = /^[a-z-]+:\/\/(.+\/tile\/)(\d+)\/(\d+)\/(\d+)$/.exec(url);
  if (!match) return null;
  const [, base = '', z, y, x] = match;
  return {
    tile: { z: Number(z), x: Number(x), y: Number(y) },
    urlFor: (tile) => `https://${base}${tile.z}/${tile.y}/${tile.x}`,
  };
}

/**
 * The tile `levels` zooms out that covers a tile, and the square of it the tile is, as a share
 * of its side from its top left corner.
 */
export function ancestorOf(
  tile: TileAddress,
  levels: number
): { tile: TileAddress; left: number; top: number; side: number } {
  const across = 2 ** levels;
  return {
    tile: { z: tile.z - levels, x: Math.floor(tile.x / across), y: Math.floor(tile.y / across) },
    left: (tile.x % across) / across,
    top: (tile.y % across) / across,
    side: 1 / across,
  };
}

/** The grey of the placeholder's background, and how far a JPEG may stray from it. */
const PLACEHOLDER_GREY = 204;
const GREY_TOLERANCE = 8;

/**
 * Whether pixels (RGBA, a tile shrunk to a few pixels a side) are the placeholder: its flat
 * grey nearly everywhere, the white lettering in the middle lifting a few of them.
 */
export function looksLikePlaceholder(pixels: Uint8ClampedArray): boolean {
  const count = Math.floor(pixels.length / 4);
  if (count === 0) return false;
  const isGrey = (i: number): boolean =>
    [0, 1, 2].every(
      (channel) => Math.abs((pixels[4 * i + channel] ?? 0) - PLACEHOLDER_GREY) <= GREY_TOLERANCE
    );
  // The corners are clear of the lettering in every placeholder.
  if (!isGrey(0) || !isGrey(count - 1)) return false;
  let grey = 0;
  for (let i = 0; i < count; i++) if (isGrey(i)) grey++;
  return grey / count >= 0.7;
}
