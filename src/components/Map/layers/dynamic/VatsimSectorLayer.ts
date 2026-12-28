import * as maplibregl from 'maplibre-gl';
import { ATC_ROLE_COLORS } from '@/lib/networkTraffic/atcRoles';
import { buildActiveFirMatches, buildActiveTraconMatches } from '@/lib/vatsimSectors/match';
import type { VatsimController } from '@/types/vatsim';
import type { VatsimSectorDataset } from '@/types/vatsimSectors';
import { moveLayersToTop, safeAddGeoJSONSource } from '../types';
import { ensurePillImage } from './badgeImages';

type SectorFeatureProperties = {
  id: string;
  name: string;
};

type SectorFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.Polygon | GeoJSON.MultiPolygon,
  SectorFeatureProperties
>;

type SectorLabelFeatureProperties = {
  id: string;
  label: string;
  imageId: string;
  kind: 'fir' | 'tracon';
};

type SectorLabelFeatureCollection = GeoJSON.FeatureCollection<
  GeoJSON.Point,
  SectorLabelFeatureProperties
>;

const INACTIVE_SOURCE_ID = 'vatsim-sectors-inactive-source';
const ACTIVE_SOURCE_ID = 'vatsim-sectors-active-source';
const TRACON_SOURCE_ID = 'vatsim-tracon-active-source';
const LABEL_SOURCE_ID = 'vatsim-sector-label-source';

const INACTIVE_LAYER_ID = 'vatsim-sectors-inactive';
const ACTIVE_FILL_LAYER_ID = 'vatsim-sectors-active-fill';
const ACTIVE_LAYER_ID = 'vatsim-sectors-active';
const LABEL_LAYER_ID = 'vatsim-sectors-labels';
const TRACON_FILL_LAYER_ID = 'vatsim-tracon-active-fill';
const TRACON_OUTLINE_LAYER_ID = 'vatsim-tracon-active-outline';

/** Centre sectors in the CTR role colour, approach sectors in the APP role colour, so the
 * map, the label strip and the panel speak one ATC palette. A staffed centre is tinted
 * inside too: the outline alone is easy to miss on a busy map. */
const SECTOR_STYLE = {
  inactiveLine: '#717880',
  activeLine: ATC_ROLE_COLORS.CTR,
  activeFillOpacity: 0.1,
  labelBg: '#0d131a',
  traconFill: 'rgba(139, 92, 246, 0.10)',
  traconOutline: ATC_ROLE_COLORS.APP,
} as const;

/**
 * A coverage tint at its full strength out wide, gone once the map is at an airport: there it
 * only colours the whole view, and the outline and label already say who covers it.
 */
const fillFadingByZoom = (opacity: number): maplibregl.ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  9,
  opacity,
  11.5,
  0,
];

type Coordinate = [number, number];

function sanitizeImageFragment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
}

function getSectorLabelImageId(kind: 'fir' | 'tracon', label: string): string {
  return `vatsim-sector-label-${kind}-${sanitizeImageFragment(label)}`;
}

function toFeature(item: {
  id: string;
  name: string;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
}): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, SectorFeatureProperties> {
  return {
    type: 'Feature',
    geometry: item.geometry,
    properties: {
      id: item.id,
      name: item.name,
    },
  };
}

function getOuterRings(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): Coordinate[][] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates[0] as Coordinate[]];
  }

  return geometry.coordinates.map((polygon) => polygon[0] as Coordinate[]);
}

function squaredDistance(a: Coordinate, b: Coordinate): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function closestPointOnSegment(point: Coordinate, start: Coordinate, end: Coordinate): Coordinate {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return start;
  }

  const t = Math.max(
    0,
    Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared)
  );

  return [start[0] + t * dx, start[1] + t * dy];
}

function topLeftCoordinate(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): Coordinate {
  const points = getOuterRings(geometry).flat();
  let minLng = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lat > maxLat) maxLat = lat;
  }

  return [minLng, maxLat];
}

function closestBoundaryCoordinate(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  reference?: Coordinate
): Coordinate {
  const target = reference ?? topLeftCoordinate(geometry);
  let bestPoint: Coordinate | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const ring of getOuterRings(geometry)) {
    for (let index = 0; index < ring.length - 1; index += 1) {
      const point = closestPointOnSegment(target, ring[index]!, ring[index + 1]!);
      const distance = squaredDistance(target, point);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestPoint = point;
      }
    }
  }

  return bestPoint ?? target;
}

function toLabelFeature(args: {
  id: string;
  label: string;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  kind: 'fir' | 'tracon';
  anchor?: Coordinate;
}): GeoJSON.Feature<GeoJSON.Point, SectorLabelFeatureProperties> {
  return {
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: closestBoundaryCoordinate(args.geometry, args.anchor),
    },
    properties: {
      id: args.id,
      label: args.label,
      imageId: getSectorLabelImageId(args.kind, args.label),
      kind: args.kind,
    },
  };
}

export function buildSectorFeatureCollections(
  dataset: VatsimSectorDataset,
  controllers: VatsimController[],
  precomputed?: { activeSectorIds: Set<string>; activeTraconIds: Set<string> }
): {
  inactive: SectorFeatureCollection;
  active: SectorFeatureCollection;
  tracon: SectorFeatureCollection;
  labels: SectorLabelFeatureCollection;
} {
  const activeSectorIds =
    precomputed?.activeSectorIds ??
    new Set(buildActiveFirMatches(dataset, controllers).map((match) => match.sectorId));
  const activeTraconIds =
    precomputed?.activeTraconIds ??
    new Set(buildActiveTraconMatches(dataset, controllers).map((match) => match.traconId));

  const activeFirs = dataset.firs.filter((fir) => activeSectorIds.has(fir.id));
  const inactiveFirs = dataset.firs.filter((fir) => !activeSectorIds.has(fir.id));
  const activeTracons = dataset.tracons.filter((tracon) => activeTraconIds.has(tracon.id));

  return {
    inactive: {
      type: 'FeatureCollection',
      features: inactiveFirs.map(toFeature),
    },
    active: {
      type: 'FeatureCollection',
      features: activeFirs.map(toFeature),
    },
    tracon: {
      type: 'FeatureCollection',
      features: activeTracons.map(toFeature),
    },
    labels: {
      type: 'FeatureCollection',
      features: [
        ...activeFirs.map((fir) =>
          toLabelFeature({
            id: fir.id,
            label: fir.icao,
            geometry: fir.geometry,
            kind: 'fir',
            anchor: fir.label,
          })
        ),
        ...activeTracons.map((tracon) =>
          toLabelFeature({
            id: tracon.id,
            label: tracon.id,
            geometry: tracon.geometry,
            kind: 'tracon',
            anchor: tracon.label,
          })
        ),
      ],
    },
  };
}

function ensureSectorLabelImages(
  map: maplibregl.Map,
  labels: SectorLabelFeatureCollection['features']
): void {
  for (const feature of labels) {
    const properties = feature.properties;
    if (!properties) {
      continue;
    }

    ensurePillImage(map, properties.imageId, properties.label, {
      backgroundColor: SECTOR_STYLE.labelBg,
      borderColor:
        properties.kind === 'tracon' ? SECTOR_STYLE.traconOutline : SECTOR_STYLE.activeLine,
      textColor:
        properties.kind === 'tracon' ? SECTOR_STYLE.traconOutline : SECTOR_STYLE.activeLine,
      fontSize: 11,
      height: 20,
      minWidth: 34,
      paddingX: 8,
      radius: 6,
    });
  }
}

/** Last uploaded state per map, so the periodic VATSIM refresh only re-uploads
 * the (world-sized) polygon sets when the active controller set or the
 * dataset itself actually changed. */
const sectorUploadMemo = new WeakMap<maplibregl.Map, string>();

export function updateVatsimSectorLayer(
  map: maplibregl.Map,
  dataset: VatsimSectorDataset,
  controllers: VatsimController[]
): void {
  const activeSectorIds = new Set(
    buildActiveFirMatches(dataset, controllers).map((match) => match.sectorId)
  );
  const activeTraconIds = new Set(
    buildActiveTraconMatches(dataset, controllers).map((match) => match.traconId)
  );

  const uploadKey = [
    dataset.version.builtAt,
    [...activeSectorIds].sort().join(','),
    [...activeTraconIds].sort().join(','),
  ].join('|');

  // Skip the rebuild when nothing changed since the last upload and the
  // sources/layers are still mounted (a style reload removes them).
  if (
    sectorUploadMemo.get(map) === uploadKey &&
    map.getSource(INACTIVE_SOURCE_ID) &&
    map.getLayer(LABEL_LAYER_ID)
  ) {
    return;
  }

  const collections = buildSectorFeatureCollections(dataset, controllers, {
    activeSectorIds,
    activeTraconIds,
  });

  safeAddGeoJSONSource(map, INACTIVE_SOURCE_ID, collections.inactive);
  safeAddGeoJSONSource(map, ACTIVE_SOURCE_ID, collections.active);
  safeAddGeoJSONSource(map, TRACON_SOURCE_ID, collections.tracon);
  safeAddGeoJSONSource(map, LABEL_SOURCE_ID, collections.labels);
  ensureSectorLabelImages(map, collections.labels.features);

  if (!map.getLayer(INACTIVE_LAYER_ID)) {
    map.addLayer({
      id: INACTIVE_LAYER_ID,
      type: 'line',
      source: INACTIVE_SOURCE_ID,
      paint: {
        'line-color': SECTOR_STYLE.inactiveLine,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 6, 1.1, 10, 1.5],
        'line-opacity': 0.55,
      },
    });
  }

  if (!map.getLayer(ACTIVE_FILL_LAYER_ID)) {
    map.addLayer(
      {
        id: ACTIVE_FILL_LAYER_ID,
        type: 'fill',
        source: ACTIVE_SOURCE_ID,
        paint: {
          'fill-color': SECTOR_STYLE.activeLine,
          'fill-opacity': fillFadingByZoom(SECTOR_STYLE.activeFillOpacity),
        },
      },
      // Under the outline, also on a map that already has it.
      map.getLayer(ACTIVE_LAYER_ID) ? ACTIVE_LAYER_ID : undefined
    );
  }

  if (!map.getLayer(ACTIVE_LAYER_ID)) {
    map.addLayer({
      id: ACTIVE_LAYER_ID,
      type: 'line',
      source: ACTIVE_SOURCE_ID,
      paint: {
        'line-color': SECTOR_STYLE.activeLine,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 6, 1.7, 10, 2.4],
        'line-opacity': 0.95,
      },
    });
  }

  if (!map.getLayer(TRACON_FILL_LAYER_ID)) {
    map.addLayer({
      id: TRACON_FILL_LAYER_ID,
      type: 'fill',
      source: TRACON_SOURCE_ID,
      paint: {
        'fill-color': SECTOR_STYLE.traconFill,
        'fill-opacity': fillFadingByZoom(1),
      },
    });
  }

  if (!map.getLayer(TRACON_OUTLINE_LAYER_ID)) {
    map.addLayer({
      id: TRACON_OUTLINE_LAYER_ID,
      type: 'line',
      source: TRACON_SOURCE_ID,
      paint: {
        'line-color': SECTOR_STYLE.traconOutline,
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 1.5, 12, 2],
        'line-opacity': 0.9,
      },
    });
  }

  if (!map.getLayer(LABEL_LAYER_ID)) {
    map.addLayer({
      id: LABEL_LAYER_ID,
      type: 'symbol',
      source: LABEL_SOURCE_ID,
      minzoom: 5,
      layout: {
        'icon-image': ['get', 'imageId'],
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.95, 9, 1, 12, 1.05],
      },
    });
  }

  sectorUploadMemo.set(map, uploadKey);
}

export function removeVatsimSectorLayer(map: maplibregl.Map): void {
  sectorUploadMemo.delete(map);
  if (map.getLayer(LABEL_LAYER_ID)) map.removeLayer(LABEL_LAYER_ID);
  if (map.getLayer(TRACON_OUTLINE_LAYER_ID)) map.removeLayer(TRACON_OUTLINE_LAYER_ID);
  if (map.getLayer(TRACON_FILL_LAYER_ID)) map.removeLayer(TRACON_FILL_LAYER_ID);
  if (map.getLayer(ACTIVE_LAYER_ID)) map.removeLayer(ACTIVE_LAYER_ID);
  if (map.getLayer(ACTIVE_FILL_LAYER_ID)) map.removeLayer(ACTIVE_FILL_LAYER_ID);
  if (map.getLayer(INACTIVE_LAYER_ID)) map.removeLayer(INACTIVE_LAYER_ID);

  if (map.getSource(LABEL_SOURCE_ID)) map.removeSource(LABEL_SOURCE_ID);
  if (map.getSource(TRACON_SOURCE_ID)) map.removeSource(TRACON_SOURCE_ID);
  if (map.getSource(ACTIVE_SOURCE_ID)) map.removeSource(ACTIVE_SOURCE_ID);
  if (map.getSource(INACTIVE_SOURCE_ID)) map.removeSource(INACTIVE_SOURCE_ID);
}

export function bringVatsimSectorLayersToTop(map: maplibregl.Map): void {
  moveLayersToTop(map, [
    INACTIVE_LAYER_ID,
    ACTIVE_FILL_LAYER_ID,
    ACTIVE_LAYER_ID,
    TRACON_FILL_LAYER_ID,
    TRACON_OUTLINE_LAYER_ID,
    LABEL_LAYER_ID,
  ]);
}

export const VATSIM_SECTOR_LAYER_IDS = [
  INACTIVE_LAYER_ID,
  ACTIVE_FILL_LAYER_ID,
  ACTIVE_LAYER_ID,
  LABEL_LAYER_ID,
  TRACON_FILL_LAYER_ID,
  TRACON_OUTLINE_LAYER_ID,
] as const;
