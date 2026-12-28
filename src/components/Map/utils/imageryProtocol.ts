/**
 * The satellite basemap's own tile loader: a tile Esri answers with its "Map data not yet
 * available" picture is filled from the nearest lower zoom that has imagery, stretched (see
 * `lib/map/imageryFallback.ts`). Blurry ground in place of a field of grey notices.
 */
import * as maplibregl from 'maplibre-gl';
import {
  IMAGERY_PROTOCOL,
  type TileAddress,
  ancestorOf,
  looksLikePlaceholder,
  parseImageryRequest,
} from '@/lib/map/imageryFallback';

const TILE_PX = 256;
/** The placeholder is 2.5 KB; real imagery this small is flat sea, checked the same way. */
const WORTH_A_LOOK_BYTES = 4096;
/** The side a tile is shrunk to before its pixels are looked at. */
const LOOK_PX = 8;
/** World Imagery covers the whole globe down to here. */
const ALWAYS_THERE_ZOOM = 9;
/** Tiles kept for the ones above them to be cut from: 64 KB each as loaded. */
const KEPT_ANCESTORS = 96;

async function isPlaceholder(bytes: ArrayBuffer): Promise<boolean> {
  const bitmap = await createImageBitmap(new Blob([bytes]), {
    resizeWidth: LOOK_PX,
    resizeHeight: LOOK_PX,
  });
  const context = new OffscreenCanvas(LOOK_PX, LOOK_PX).getContext('2d');
  if (!context) return false;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return looksLikePlaceholder(context.getImageData(0, 0, LOOK_PX, LOOK_PX).data);
}

/** A tile's bytes, or null when Esri has no imagery for it. */
async function fetchImagery(url: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Imagery tile ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > WORTH_A_LOOK_BYTES) return bytes;
  return (await isPlaceholder(bytes)) ? null : bytes;
}

// Many tiles share one ancestor, so each is fetched and decoded once and kept a while.
const ancestors = new Map<string, Promise<ImageBitmap | null>>();

function ancestorBitmap(
  tile: TileAddress,
  urlFor: (tile: TileAddress) => string
): Promise<ImageBitmap | null> {
  const key = `${tile.z}/${tile.x}/${tile.y}`;
  let bitmap = ancestors.get(key);
  if (!bitmap) {
    bitmap = fetchImagery(urlFor(tile))
      .then((bytes) => (bytes ? createImageBitmap(new Blob([bytes])) : null))
      .catch(() => {
        // Not kept: the next tile that needs it asks again.
        ancestors.delete(key);
        return null;
      });
    ancestors.set(key, bitmap);
    if (ancestors.size > KEPT_ANCESTORS) {
      const [oldest] = ancestors.keys();
      if (oldest !== undefined) ancestors.delete(oldest);
    }
  }
  return bitmap;
}

/** The part of a lower-zoom tile that one tile covers, stretched to a whole tile. */
async function cutFrom(
  bitmap: ImageBitmap,
  { left, top, side }: { left: number; top: number; side: number }
): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(TILE_PX, TILE_PX);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas for an imagery tile');
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    bitmap,
    left * bitmap.width,
    top * bitmap.height,
    side * bitmap.width,
    side * bitmap.height,
    0,
    0,
    TILE_PX,
    TILE_PX
  );
  return (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer();
}

let registered = false;

/** Makes the protocol known to MapLibre; once is enough for every map in the window. */
export function registerImageryProtocol(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(IMAGERY_PROTOCOL, async (params, abortController) => {
    const request = parseImageryRequest(params.url);
    if (!request) throw new Error(`Not an imagery tile: ${params.url}`);
    const { tile, urlFor } = request;
    const own = await fetchImagery(urlFor(tile), abortController.signal);
    if (own) return { data: own };
    for (let levels = 1; tile.z - levels >= ALWAYS_THERE_ZOOM; levels++) {
      const from = ancestorOf(tile, levels);
      const bitmap = await ancestorBitmap(from.tile, urlFor);
      if (bitmap) return { data: await cutFrom(bitmap, from) };
    }
    throw new Error(`No imagery under tile ${tile.z}/${tile.x}/${tile.y}`);
  });
}
