import {
  getHelipadCircle,
  getHelipadPolygon,
  getRunwayOverrunPolygons,
  getRunwayPolygon,
  getRunwayShoulderPolygon,
  getWaterRunwayPolygon,
} from '@/lib/parsers/apt/runwayHelper';
import type { ParsedAirport } from '@/types/apt';
import { SurfaceType } from '@/types/apt';
import type {
  Helipad,
  LinearFeature,
  Pavement,
  Runway,
  TaxiNetwork,
  WaterRunway,
  Windsock,
} from '@/types/apt';

/**
 * Land and water runways in one source. Water lanes carry `water: true` so
 * the centerline and outline layers can leave them alone.
 */
export function createRunwayGeoJSON(
  runways: Runway[],
  waterRunways: WaterRunway[] = []
): GeoJSON.FeatureCollection {
  const land: GeoJSON.Feature[] = runways.map((runway) => ({
    type: 'Feature' as const,
    geometry: {
      type: 'Polygon' as const,
      coordinates: [getRunwayPolygon(runway)],
    },
    properties: {
      surface: runway.surface_type,
      name: `${runway.ends[0].name}-${runway.ends[1].name}`,
      width: runway.width,
      water: false,
      centerlineLights: runway.centerline_lights,
      edgeLights: runway.edge_lights,
      shoulderSurface: runway.shoulder_surface_type,
      shoulderWidth: runway.shoulder_width,
    },
  }));
  const water: GeoJSON.Feature[] = waterRunways.map((runway) => ({
    type: 'Feature' as const,
    geometry: {
      type: 'Polygon' as const,
      coordinates: [getWaterRunwayPolygon(runway)],
    },
    properties: {
      surface: SurfaceType.WATER_RUNWAY,
      name: `${runway.ends[0].name}-${runway.ends[1].name}`,
      width: runway.width,
      water: true,
      perimeterBuoys: runway.perimeter_buoys,
    },
  }));
  return { type: 'FeatureCollection', features: [...land, ...water] };
}

/** Each helipad's pad (a polygon with its `surface`) and the circle painted on it (a line). */
export function createHelipadGeoJSON(helipads: Helipad[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const helipad of helipads) {
    const properties = { surface: helipad.surface_type, name: helipad.name };
    features.push(
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [getHelipadPolygon(helipad)] },
        properties,
      },
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: getHelipadCircle(helipad) },
        properties,
      }
    );
  }
  return { type: 'FeatureCollection', features };
}

/** Overrun and blast pad rectangles beyond the runway ends, tagged with the runway surface. */
export function createRunwayOverrunGeoJSON(runways: Runway[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const runway of runways) {
    for (const { endName, polygon } of getRunwayOverrunPolygons(runway)) {
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [polygon] },
        properties: { surface: runway.surface_type, endName },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export function createRunwayShoulderGeoJSON(runways: Runway[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (const runway of runways) {
    const polygon = getRunwayShoulderPolygon(runway);
    if (!polygon) continue;

    features.push({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [polygon],
      },
      properties: {
        surface: runway.shoulder_surface_type,
        name: `${runway.ends[0].name}-${runway.ends[1].name} shoulder`,
        runwaySurface: runway.surface_type,
        shoulderWidth: runway.shoulder_width,
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

export function createBoundaryGeoJSON(
  boundaries: ParsedAirport['boundaries']
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: boundaries.map((boundary) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: boundary.paths.map((path: { coordinates: [number, number][] }) =>
          path.coordinates.map(([lon, lat]) => [lon, lat])
        ),
      },
      properties: {},
    })),
  };
}

export function createPavementGeoJSON(pavements: Pavement[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pavements.map((pavement) => {
      // Build coordinates array: outer ring first, then holes
      const coordinates: [number, number][][] = [
        pavement.coordinates.map(([lon, lat]) => [lon, lat]),
      ];

      // Add holes if present
      if (pavement.holes) {
        for (const hole of pavement.holes) {
          coordinates.push(hole.map(([lon, lat]) => [lon, lat]));
        }
      }

      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Polygon' as const,
          coordinates,
        },
        properties: {
          name: pavement.name,
          surface: pavement.surface_type,
          smoothness: pavement.smoothness,
        },
      };
    }),
  };
}

/**
 * Create GeoJSON FeatureCollection for linear features (painted lines and
 * line lights). A segment is kept when it has paint (lineType >= 1) or
 * lights (lightingType >= 1); the paint layers filter on lineType and the
 * glow layer on lightingType, so one source serves both. Per X-Plane spec
 * lineType 0 = "Nothing" (no painted line).
 */
export function createLinearFeatureGeoJSON(
  linearFeatures: LinearFeature[]
): GeoJSON.FeatureCollection {
  const filtered = linearFeatures.filter(
    (feature) => (feature.painted_line_type ?? 0) >= 1 || (feature.lighting_line_type ?? 0) >= 1
  );

  return {
    type: 'FeatureCollection',
    features: filtered.map((feature) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'LineString' as const,
        coordinates: feature.coordinates.map(([lon, lat]) => [lon, lat]),
      },
      properties: {
        name: feature.name,
        lineType: feature.painted_line_type,
        lightingType: feature.lighting_line_type,
      },
    })),
  };
}

/**
 * Create GeoJSON FeatureCollection for windsocks
 */
export function createWindsockGeoJSON(windsocks: Windsock[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: windsocks.map((windsock) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [windsock.longitude, windsock.latitude],
      },
      properties: {
        name: windsock.name,
        illuminated: windsock.illuminated,
      },
    })),
  };
}

/**
 * Create GeoJSON FeatureCollection for taxiway name labels.
 * Places a Point at the midpoint of each taxi network edge.
 * Skips edges with runway-style names (containing '/').
 */
export function createTaxiwayNameGeoJSON(taxiNetwork: TaxiNetwork): GeoJSON.FeatureCollection {
  const nodeMap = new Map<number, { lat: number; lon: number }>();
  for (const node of taxiNetwork.nodes) {
    nodeMap.set(node.id, { lat: node.latitude, lon: node.longitude });
  }

  const features: GeoJSON.Feature[] = [];
  for (const edge of taxiNetwork.edges) {
    // Skip runway-style names (e.g. "09L/27R")
    if (edge.name.includes('/')) continue;

    const from = nodeMap.get(edge.fromNodeId);
    const to = nodeMap.get(edge.toNodeId);
    if (!from || !to) continue;

    const midLat = (from.lat + to.lat) / 2;
    const midLon = (from.lon + to.lon) / 2;

    features.push({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [midLon, midLat],
      },
      properties: {
        name: edge.name,
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Build the raw ground routing network for display: the taxi routing graph
 * (apt.dat rows 1201 nodes + 1202 edges) and the service road network (1206),
 * which share the same node pool.
 *
 * This reads the parsed `TaxiNetwork` rather than the routing `TaxiGraph`,
 * because the graph is lossy for drawing purposes: it stores one-way edges only
 * once, inflates runway edge distances tenfold as a routing weight, and drops
 * the node usage flag entirely.
 *
 * Returns two collections because edges and nodes need different geometry types
 * and so different MapLibre layers.
 */
export function createRoutingNetworkGeoJSON(taxiNetwork: TaxiNetwork): {
  edges: GeoJSON.FeatureCollection;
  nodes: GeoJSON.FeatureCollection;
} {
  const nodeMap = new Map<number, { lat: number; lon: number }>();
  for (const node of taxiNetwork.nodes) {
    nodeMap.set(node.id, { lat: node.latitude, lon: node.longitude });
  }

  const edgeFeatures: GeoJSON.Feature[] = [];

  const pushEdge = (
    fromNodeId: number,
    toNodeId: number,
    kind: 'taxi' | 'runway' | 'truck',
    oneway: boolean,
    name: string
  ): void => {
    const from = nodeMap.get(fromNodeId);
    const to = nodeMap.get(toNodeId);
    // Edges referencing a node that isn't in the file are dropped rather than
    // drawn to (0, 0), which would streak a line across the Atlantic.
    if (!from || !to) return;

    edgeFeatures.push({
      type: 'Feature' as const,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [from.lon, from.lat],
          [to.lon, to.lat],
        ],
      },
      properties: { kind, oneway, name },
    });
  };

  for (const edge of taxiNetwork.edges) {
    pushEdge(
      edge.fromNodeId,
      edge.toNodeId,
      edge.widthClass === 'runway' ? 'runway' : 'taxi',
      edge.direction === 'oneway',
      edge.name
    );
  }

  for (const edge of taxiNetwork.truckEdges) {
    pushEdge(edge.fromNodeId, edge.toNodeId, 'truck', edge.direction === 'oneway', edge.name ?? '');
  }

  const nodeFeatures: GeoJSON.Feature[] = taxiNetwork.nodes.map((node) => ({
    type: 'Feature' as const,
    geometry: {
      type: 'Point' as const,
      coordinates: [node.longitude, node.latitude],
    },
    properties: { usage: node.usage, nodeId: node.id },
  }));

  return {
    edges: { type: 'FeatureCollection', features: edgeFeatures },
    nodes: { type: 'FeatureCollection', features: nodeFeatures },
  };
}
