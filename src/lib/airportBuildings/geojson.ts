import type { AirportBuilding } from './types';

/** Buildings as map features: one closed polygon each, with the height it rises to. */
export function buildingsGeoJSON(
  buildings: AirportBuilding[]
): GeoJSON.FeatureCollection<GeoJSON.Polygon, { height: number }> {
  return {
    type: 'FeatureCollection',
    features: buildings.flatMap((building) => {
      const first = building.outline[0];
      if (!first || building.outline.length < 3) return [];
      return [
        {
          type: 'Feature' as const,
          properties: { height: building.heightM },
          geometry: { type: 'Polygon' as const, coordinates: [[...building.outline, first]] },
        },
      ];
    }),
  };
}
