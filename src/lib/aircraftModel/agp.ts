import type { Degrees, Meters } from '@/types/units';

/** One object an `.agp` places. Offsets are from the assembly's anchor, in OBJ8 axes. */
export interface AgpPlacement {
  /** The OBJ, as the file names it (a path beside the `.agp`, or a `lib/` library path). */
  object: string;
  /** East of the anchor. */
  x: Meters;
  /** South of the anchor (OBJ8's z), so north is negative. */
  z: Meters;
  /** Above the ground (`OBJ_DELTA`), 0 for the rest. */
  height: Meters;
  /** Clockwise from north, seen from above. */
  heading: Degrees;
}

/**
 * The objects an X-Plane autogen point (`.agp`) places. The file gives positions in pixels of its
 * ground texture, y north: `TEXTURE_SCALE` is that texture's size in pixels and `TEXTURE_WIDTH`
 * its width in metres, and everything is measured from `ANCHOR_PT`, or from the middle of the
 * tile in a file without one (a third of X-Plane's). Only the first tile is read.
 */
export function parseAgp(text: string): AgpPlacement[] {
  const objects: string[] = [];
  const raw: { index: number; px: number; py: number; heading: number; height: number }[] = [];
  let scalePx = 0;
  let widthM = 0;
  let anchor: [number, number] | null = null;
  /** The middle of the first tile, which the file is placed by when it names no anchor. */
  let middle: [number, number] | null = null;
  let tiles = 0;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    const n = (i: number) => Number(t[i]);
    switch (t[0]) {
      case 'OBJECT':
        objects.push(t.slice(1).join(' ').replace(/\\/g, '/'));
        break;
      case 'TEXTURE_SCALE':
        scalePx = n(1);
        break;
      case 'TEXTURE_WIDTH':
        widthM = n(1);
        break;
      case 'TILE':
        tiles++;
        if (tiles === 1) middle = [(n(1) + n(3)) / 2, (n(2) + n(4)) / 2];
        break;
      case 'ANCHOR_PT':
        if (tiles === 1) anchor = [n(1), n(2)];
        break;
      case 'OBJ_GRADED':
      case 'OBJ_DRAPED':
        if (tiles === 1) raw.push({ px: n(1), py: n(2), heading: n(3), height: 0, index: n(4) });
        break;
      // An object the airport may raise (a control tower on a shaft that reaches below the
      // ground): an object placement gives no height, so it stands as it is modelled.
      case 'OBJ_SCRAPER':
        if (tiles === 1) raw.push({ px: n(1), py: n(2), heading: n(3), height: 0, index: n(4) });
        break;
      case 'OBJ_DELTA':
        if (tiles === 1) raw.push({ px: n(1), py: n(2), heading: n(3), height: n(4), index: n(5) });
        break;
    }
  }
  anchor ??= middle;
  if (!anchor || !(scalePx > 0) || !(widthM > 0)) return [];
  const metersPerPixel = widthM / scalePx;
  const [anchorX, anchorY] = anchor;
  return raw.flatMap((placement) => {
    const object = objects[placement.index];
    if (!object) return [];
    return [
      {
        object,
        x: (placement.px - anchorX) * metersPerPixel,
        z: -(placement.py - anchorY) * metersPerPixel,
        height: placement.height,
        heading: placement.heading,
      },
    ];
  });
}
