import type { DrapedGround, GroundPaint } from './drapedGround';

export interface GroundFeatureProperties {
  /** An apt.dat surface code, for the map's own colour and grain; absent for paint. */
  surface?: number;
  /** A painted area's colour name, or a pack material's own `#rrggbb`. */
  paint?: GroundPaint;
  color?: string;
  hatched: boolean;
}

/** The ground a tile paints as map features, in drawing order. */
export function groundGeoJSON(
  ground: readonly DrapedGround[]
): GeoJSON.FeatureCollection<GeoJSON.Polygon, GroundFeatureProperties> {
  return {
    type: 'FeatureCollection',
    features: ground.map(({ coordinates, holes, look }) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [coordinates, ...(holes ?? [])].map((ring) =>
          ring.map(([longitude, latitude]) => [longitude, latitude])
        ),
      },
      properties:
        look.kind === 'surface'
          ? { surface: look.surface, hatched: false }
          : look.kind === 'paint'
            ? { paint: look.paint, hatched: look.hatched }
            : { color: look.color, hatched: false },
    })),
  };
}
