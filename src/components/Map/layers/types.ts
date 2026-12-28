import * as maplibregl from 'maplibre-gl';

// TODO: Refactor all map layer management into a unified abstraction.
// Currently every layer file (dynamic/, airport/, navigation/) duplicates
// add/remove/visibility logic with inconsistent style-load guards
// (once('idle'), once('style.load'), once('styledata'), isStyleLoaded checks).
// A single LayerManager class should own the map reference, queue add/remove
// operations during style transitions, and provide a consistent lifecycle
// (add, update, remove, setVisibility) for all layer types.

/**
 * True once `map.remove()` has run: MapLibre drops the style, and every image,
 * source or layer call after that throws. Check it after any `await` that ends
 * in a map call (Sentry X-DISPATCH-9T).
 */
export function isMapRemoved(map: maplibregl.Map): boolean {
  return !map.style;
}

/**
 * Run a map mutation (layer/source removal etc.) safely.
 * Bails out if the map style has been destroyed; otherwise runs synchronously.
 * If the style isn't fully loaded, defers to the next idle event.
 */
export function safeRemove(map: maplibregl.Map, fn: () => void): void {
  if (!map.getStyle()) return;
  if (map.isStyleLoaded()) {
    fn();
  } else {
    map.once('idle', () => {
      if (map.getStyle()) fn();
    });
  }
}

/**
 * Helper to safely remove layers and source.
 * Defers removal if the map is mid-render to prevent MapLibre crash.
 */
export function removeLayersAndSource(
  map: maplibregl.Map,
  layerId: string,
  sourceId: string,
  additionalLayerIds?: string[]
): void {
  safeRemove(map, () => {
    if (additionalLayerIds) {
      for (const id of additionalLayerIds) {
        if (map.getLayer(id)) {
          map.removeLayer(id);
        }
      }
    }

    if (map.getLayer(layerId)) {
      map.removeLayer(layerId);
    }

    if (map.getSource(sourceId)) {
      map.removeSource(sourceId);
    }
  });
}

/**
 * Idempotent GeoJSON-source add. If the source already exists, update its
 * data via setData(); otherwise add it fresh.
 *
 * MapLibre's `addSource` throws on duplicate IDs (see GeoJSONSource.id docs:
 * "Must not be used by any existing source"). Layers with an async init step
 * (loadImages, ensureIcons) can race: two concurrent calls both pass the
 * `remove()` step, both await, and the second `addSource` throws.
 *
 * Mirrors `BaseLayerRenderer.addSource()` for the airport-layer family.
 */
export function safeAddGeoJSONSource(
  map: maplibregl.Map,
  sourceId: string,
  data: GeoJSON.GeoJSON
): void {
  const existing = map.getSource(sourceId);
  if (existing && 'setData' in existing) {
    (existing as maplibregl.GeoJSONSource).setData(data);
    return;
  }
  map.addSource(sourceId, { type: 'geojson', data });
}

/**
 * Move layers to the top of the style, skipping the calls entirely when they
 * already sit there in the given order.
 *
 * MapLibre's `moveLayer` sets `_layerOrderChanged` unconditionally — even for
 * a layer that is already last — and that flag forces a full symbol placement
 * pass over every symbol layer on the next frame. Callers that re-assert
 * z-order on live data (the own-aircraft layer does it per position snapshot)
 * must therefore no-op when the order is already correct.
 */
export function moveLayersToTop(map: maplibregl.Map, layerIds: readonly string[]): void {
  const present = layerIds.filter((id) => map.getLayer(id));
  if (present.length === 0) return;

  const order = map.getLayersOrder();
  const tail = order.slice(-present.length);
  if (present.every((id, i) => tail[i] === id)) return;

  for (const id of present) {
    map.moveLayer(id);
  }
}

/**
 * Helper to set visibility on multiple layers
 */
export function setLayersVisibility(
  map: maplibregl.Map,
  layerIds: string[],
  visible: boolean
): void {
  const visibility = visible ? 'visible' : 'none';
  for (const id of layerIds) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', visibility);
    }
  }
}

/** Traffic, network overlays and the own aircraft: airport geometry must never cover them. */
const OVERLAY_LAYER_PREFIXES = [
  'player-plane',
  'flight-trail-',
  'flight-touchdown-',
  'flight-replay-',
  'sim-traffic',
  'vatsim-',
  'ivao-',
  'network-',
];

/**
 * Overlay layers that take clicks of their own. The airport hit-box is wide at low zoom and
 * sits under most of them, so an airport click defers to anything here at the same point.
 */
export const OVERLAY_CLICK_LAYER_IDS = [
  'vatsim-pilots',
  'ivao-pilots',
  'vatsim-pilots-glide',
  'ivao-pilots-glide',
] as const;

/**
 * True when a clickable overlay feature sits at `point`, so the click belongs to it. A pilot
 * on the ground does not count: parked aircraft cover the airport dot, and that click is the
 * airport's.
 */
export function overlayClaimsClick(map: maplibregl.Map, point: maplibregl.PointLike): boolean {
  const layers = OVERLAY_CLICK_LAYER_IDS.filter((id) => map.getLayer(id));
  if (layers.length === 0) return false;
  return (
    map.queryRenderedFeatures(point, { layers, filter: ['!', ['get', 'onGround']] }).length > 0
  );
}

export function isOverlayLayerId(id: string): boolean {
  return OVERLAY_LAYER_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** The lowest overlay layer, so a layer inserted before it sits under all of them. */
export function overlayLayerBeforeId(map: maplibregl.Map): string | undefined {
  return map.getLayersOrder().find(isOverlayLayerId);
}
