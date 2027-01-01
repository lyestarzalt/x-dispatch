import type * as maplibregl from 'maplibre-gl';

/** The part of the map this needs; a plain object stands in for it in tests. */
type TerrainMap = Pick<maplibregl.Map, 'on' | 'once' | 'getTerrain' | 'setTerrain'>;

/**
 * Puts the 3D terrain back after the graphics context was lost and restored (the GPU
 * process crashed, a driver reset, the display changed: Sentry X-DISPATCH-3V). MapLibre
 * rebuilds the style by itself, but the ground it drapes over the terrain keeps textures
 * of the lost context, so part of the airport stays undrawn until the terrain is set
 * again. Waits for the rebuilt style to settle, then sets the same terrain anew.
 */
export function restoreTerrainAfterContextLoss(map: TerrainMap): void {
  map.on('webglcontextrestored', () => {
    map.once('idle', () => {
      // Outside the map's own event, as for any call that changes the terrain.
      setTimeout(() => resetTerrain(map), 0);
    });
  });
}

function resetTerrain(map: TerrainMap): void {
  const terrain = map.getTerrain();
  if (!terrain) return;
  map.setTerrain(null);
  map.setTerrain(terrain);
}
