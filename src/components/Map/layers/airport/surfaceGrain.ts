/**
 * The grain of the ground: X-Plane's own texture for each surface, tiled over the flat colour
 * of runways and pavement once the map is close enough to see it.
 *
 * A fill pattern is sized in screen pixels, so one tile covers about 16 m of ground at zoom 18
 * (X-Plane's own tile is 18 to 22 m), twice that a zoom level out and half a level in.
 */
import type * as maplibregl from 'maplibre-gl';
import { SURFACE_TYPES } from '@/config/mapStyles/surfaceColors';
import type { DdsPixels } from '@/lib/aircraftModel/dds';
import { runwayTextureName, surfaceTextureName } from '@/lib/airports/surface';
import { isMapRemoved } from '../types';

const IMAGE_PREFIX = 'surface-grain-';
/** Textures are drawn at half their pixel size, so they stay sharp on a dense screen. */
const PIXEL_RATIO = 2;
/** The grain comes in over this zoom range; further out a tile would be a block of the airport. */
const FADE_IN_ZOOM = [15.5, 16.5] as const;

export type SurfaceTextureLoader = (name: string) => Promise<DdsPixels | null>;

const grainImageId = (name: string): string => `${IMAGE_PREFIX}${name}`;

/** The surface codes that have a texture. */
const GRAINED_CODES = SURFACE_TYPES.filter((code) => surfaceTextureName(code) !== null);

/** What the surfaces of a source are: X-Plane draws one concrete differently on a runway. */
export type GrainUse = 'pavement' | 'runway';

/** The pattern image of a feature from its `surface` property. */
function grainPattern(use: GrainUse): maplibregl.ExpressionSpecification {
  const textureName = use === 'runway' ? runwayTextureName : surfaceTextureName;
  const expression: unknown[] = ['match', ['get', 'surface']];
  for (const code of GRAINED_CODES) {
    expression.push(code, grainImageId(textureName(code) ?? ''));
  }
  expression.push('');
  return expression as maplibregl.ExpressionSpecification;
}

/**
 * The fill layer that lays the grain over the surfaces of `source`; add it straight after the
 * layer that fills them with their colour.
 */
export function surfaceGrainLayer(
  id: string,
  source: string,
  use: GrainUse = 'pavement'
): maplibregl.FillLayerSpecification {
  return {
    id,
    type: 'fill',
    source,
    minzoom: FADE_IN_ZOOM[0],
    filter: ['in', ['get', 'surface'], ['literal', GRAINED_CODES]],
    paint: {
      'fill-pattern': grainPattern(use),
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], FADE_IN_ZOOM[0], 0, FADE_IN_ZOOM[1], 1],
    },
  };
}

const CLEAR = { width: 1, height: 1, data: new Uint8Array(4) };
const loaders = new WeakMap<maplibregl.Map, SurfaceTextureLoader>();

/**
 * Gives the map the textures its grain layers ask for, each when it is first asked for: an
 * airport uses two to five of the thirty-four. Until a texture has been read, and for one
 * X-Plane does not have, the surface keeps its flat colour. A basemap switch drops the images
 * and the layers simply ask again.
 */
export function ensureSurfaceGrainImages(map: maplibregl.Map, load: SurfaceTextureLoader): void {
  const wired = loaders.has(map);
  loaders.set(map, load);
  if (wired) return;
  map.on('styleimagemissing', (event) => {
    if (!event.id.startsWith(IMAGE_PREFIX) || map.hasImage(event.id)) return;
    // A clear dot meanwhile, so the layer draws nothing and the map does not report the image.
    map.addImage(event.id, CLEAR);
    const name = event.id.slice(IMAGE_PREFIX.length);
    void loaders
      .get(map)?.(name)
      .then((texture) => {
        if (!texture || isMapRemoved(map)) return;
        if (map.hasImage(event.id)) map.removeImage(event.id);
        map.addImage(
          event.id,
          { width: texture.width, height: texture.height, data: texture.rgba },
          { pixelRatio: PIXEL_RATIO }
        );
      })
      .catch(() => undefined);
  });
}
