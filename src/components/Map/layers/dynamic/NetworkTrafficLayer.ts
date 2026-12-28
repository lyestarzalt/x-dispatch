/**
 * Pilots of one online network on the map: an aircraft silhouette turned to the heading,
 * with the callsign and flight level beside it once zoomed in. One instance per network;
 * the two never show together.
 */
import * as maplibregl from 'maplibre-gl';
import { labelFont } from '@/lib/map/labelFonts';
import { TRAFFIC_3D_MIN_ZOOM } from '@/lib/trafficModels/trafficAircraft';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import { useMapStore } from '@/stores/mapStore';
import type { NetworkId, NetworkPilot } from '@/types/networkTraffic';
import { moveLayersToTop, safeAddGeoJSONSource, setLayersVisibility } from '../types';
import { ensureAircraftIcons, ensureFallbackIcon, normalizeIcao } from './aircraftIcons';

/** Line and icon colour per network: the --success and --cat-blue tokens. */
export const NETWORK_COLORS: Record<NetworkId, string> = {
  vatsim: '#22c55e',
  ivao: '#60a5fa',
};

/**
 * What the pilot can pick for online traffic: each network's own colour, or one of the two
 * for both. Other colours stay with the own aircraft and sim traffic.
 */
export const NETWORK_TRAFFIC_COLOR_CHOICES = ['network', 'green', 'blue'] as const;
export type NetworkTrafficColorChoice = (typeof NETWORK_TRAFFIC_COLOR_CHOICES)[number];

const TRAFFIC_COLOR_HEX: Record<Exclude<NetworkTrafficColorChoice, 'network'>, string> = {
  green: NETWORK_COLORS.vatsim,
  blue: NETWORK_COLORS.ivao,
};

/** Icon, label and route colour for a network's pilots under the pilot's choice. */
export function networkTrafficColor(
  network: NetworkId,
  choice: NetworkTrafficColorChoice = 'network'
): string {
  return choice === 'network' ? NETWORK_COLORS[network] : TRAFFIC_COLOR_HEX[choice];
}

function ids(network: NetworkId) {
  return {
    source: `${network}-pilots-source`,
    icons: `${network}-pilots`,
    labels: `${network}-labels`,
  };
}

/**
 * The pilots drawn as 3D models, once more: their labels and the place a click lands, where
 * the models are by now between two position reports (`setNetworkPilotsGliding`).
 */
function glideIds(network: NetworkId) {
  return {
    source: `${network}-pilots-glide-source`,
    icons: `${network}-pilots-glide`,
    labels: `${network}-labels-glide`,
  };
}

export function networkTrafficLayerIds(network: NetworkId): string[] {
  const { icons, labels } = ids(network);
  const glide = glideIds(network);
  return [icons, labels, glide.icons, glide.labels];
}

/** The pilots drawn as 3D models, by network (`markNetworkPilotsModelled`). */
const modelled = new Map<NetworkId, readonly number[]>();
/** The pilot the camera is held on, by network (`setNetworkPilotViewed`). */
const viewed = new Map<NetworkId, number>();

/**
 * Keeps the pilots drawn as 3D models out of the flat layers once the map is zoomed in, where
 * the models and the gliding labels stand for them. Null when no pilot has a model.
 */
function withoutModelled(network: NetworkId): maplibregl.FilterSpecification | null {
  const pilotIds = modelled.get(network) ?? [];
  const viewedId = viewed.get(network);
  const zoomedIn: maplibregl.FilterSpecification | null =
    pilotIds.length === 0
      ? null
      : [
          'any',
          ['<', ['zoom'], TRAFFIC_3D_MIN_ZOOM],
          ['!', ['in', ['get', 'id'], ['literal', [...pilotIds]]]],
        ];
  if (viewedId === undefined) return zoomedIn;
  const notViewed: maplibregl.FilterSpecification = ['!=', ['get', 'id'], viewedId];
  return zoomedIn ? ['all', zoomedIn, notViewed] : notViewed;
}

function applyModelledFilter(map: maplibregl.Map, network: NetworkId): void {
  if (!map.getStyle()) return;
  const { icons, labels } = ids(network);
  for (const id of [icons, labels]) {
    if (map.getLayer(id)) map.setFilter(id, withoutModelled(network));
  }
}

/**
 * The pilot the camera is held on, null for none: its flat icon and label go at any zoom.
 * They stand where it was last reported, which an airliner leaves by 3 km before the next
 * report, and beside the model that reads as a second aircraft.
 */
export function setNetworkPilotViewed(
  map: maplibregl.Map,
  network: NetworkId,
  pilotId: number | null
): void {
  if ((viewed.get(network) ?? null) === pilotId) return;
  if (pilotId === null) viewed.delete(network);
  else viewed.set(network, pilotId);
  applyModelledFilter(map, network);
}

function iconsOf(pilots: NetworkPilot[]): string[] {
  const codes = new Set<string>();
  for (const p of pilots) {
    if (p.flightPlan?.aircraft) codes.add(normalizeIcao(p.flightPlan.aircraft));
  }
  return [...codes];
}

export function createNetworkPilotGeoJSON(pilots: NetworkPilot[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pilots.map((p) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [p.longitude, p.latitude] },
      properties: {
        id: p.id,
        callsign: p.callsign,
        heading: p.headingDeg,
        acIcon: p.flightPlan?.aircraft ? normalizeIcao(p.flightPlan.aircraft) : '',
        onGround: p.onGround,
        // Metres above sea level the symbol is drawn at; it shows when the map is tilted (#136).
        heightM: p.onGround ? 0 : Math.max(0, p.altitudeFt * METERS_PER_FOOT),
        label: p.onGround
          ? p.callsign
          : `${p.callsign}\nFL${String(Math.max(0, Math.round(p.altitudeFt / 100))).padStart(3, '0')}`,
      },
    })),
  };
}

export async function addNetworkTrafficLayer(
  map: maplibregl.Map,
  network: NetworkId,
  pilots: NetworkPilot[],
  color: string = NETWORK_COLORS[network]
): Promise<void> {
  if (!map.getStyle()) return;
  const { source, icons, labels } = ids(network);

  await ensureFallbackIcon(map);
  await ensureAircraftIcons(map, iconsOf(pilots));
  // The map may have gone away, or another caller may have mounted us, during the awaits.
  if (!map.getStyle()) return;
  safeAddGeoJSONSource(map, source, createNetworkPilotGeoJSON(pilots));
  if (map.getLayer(icons)) return;

  addPilotLayers(map, ids(network), color, false);
  for (const id of [icons, labels]) map.setFilter(id, withoutModelled(network));
}

/** The icon and label layers of a pilots source. `gliding` is the 3D models' own pair. */
function addPilotLayers(
  map: maplibregl.Map,
  { source, icons, labels }: ReturnType<typeof ids>,
  color: string,
  gliding: boolean
): void {
  map.addLayer({
    id: icons,
    type: 'symbol',
    source,
    ...(gliding ? { minzoom: TRAFFIC_3D_MIN_ZOOM } : {}),
    layout: {
      'icon-image': [
        'coalesce',
        ['image', ['concat', 'ac-', ['get', 'acIcon']]],
        ['image', 'ac-fallback'],
      ],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 6, 0.8, 10, 1, 14, 1.2],
      'icon-rotate': ['get', 'heading'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-height-offset': ['get', 'heightM'],
      'symbol-height-anchor': 'absolute',
    },
    // Under a model the icon is not drawn; it is there for the click.
    paint: { 'icon-color': color, 'icon-opacity': gliding ? 0 : 1 },
  });

  map.addLayer({
    id: labels,
    type: 'symbol',
    source,
    minzoom: gliding ? TRAFFIC_3D_MIN_ZOOM : 5,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': labelFont(map, 'semibold'),
      'text-size': ['interpolate', ['linear'], ['zoom'], 5, 9, 8, 10, 12, 11],
      'text-offset': [1.4, 0],
      'text-anchor': 'left',
      'text-justify': 'left',
      'text-line-height': 1.1,
      'text-optional': true,
      // A label that moves several times a second is not held back for its neighbours.
      ...(gliding ? { 'text-allow-overlap': true, 'text-ignore-placement': true } : {}),
      'symbol-height-offset': ['get', 'heightM'],
      'symbol-height-anchor': 'absolute',
    },
    paint: {
      'text-color': color,
      'text-halo-color': 'rgba(0, 0, 0, 0.85)',
      'text-halo-width': 1.2,
    },
  });
}

export async function updateNetworkTrafficLayer(
  map: maplibregl.Map,
  network: NetworkId,
  pilots: NetworkPilot[],
  color: string = NETWORK_COLORS[network]
): Promise<void> {
  const { source, icons, labels } = ids(network);
  const existing = map.getSource(source) as maplibregl.GeoJSONSource | undefined;
  if (!existing) return addNetworkTrafficLayer(map, network, pilots, color);
  await ensureAircraftIcons(map, iconsOf(pilots));
  if (!map.getStyle()) return;
  existing.setData(createNetworkPilotGeoJSON(pilots));
  // The colour is a setting; repaint only when it changed.
  if (map.getLayer(icons) && map.getPaintProperty(icons, 'icon-color') !== color) {
    map.setPaintProperty(icons, 'icon-color', color);
  }
  if (map.getLayer(labels) && map.getPaintProperty(labels, 'text-color') !== color) {
    map.setPaintProperty(labels, 'text-color', color);
  }
}

export function removeNetworkTrafficLayer(map: maplibregl.Map, network: NetworkId): void {
  if (!map.getStyle()) return;
  for (const id of networkTrafficLayerIds(network)) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  for (const source of [ids(network).source, glideIds(network).source]) {
    if (map.getSource(source)) map.removeSource(source);
  }
}

export function setNetworkTrafficLayerVisibility(
  map: maplibregl.Map,
  network: NetworkId,
  visible: boolean
): void {
  setLayersVisibility(map, networkTrafficLayerIds(network), visible);
}

export function bringNetworkTrafficLayersToTop(map: maplibregl.Map, network: NetworkId): void {
  moveLayersToTop(map, networkTrafficLayerIds(network));
}

const clickHandlerSetup = new WeakMap<maplibregl.Map, Set<string>>();

/**
 * A click on a pilot selects it in the map store; the card and the route follow from there. A
 * double click flies the map to it and circles it.
 */
export function setupNetworkTrafficClickHandler(map: maplibregl.Map, network: NetworkId): void {
  listenForPilotClicks(map, network, ids(network).icons);
}

function listenForPilotClicks(map: maplibregl.Map, network: NetworkId, icons: string): void {
  const done = clickHandlerSetup.get(map) ?? new Set<string>();
  if (done.has(icons)) return;
  done.add(icons);
  clickHandlerSetup.set(map, done);

  map.on('click', icons, (e) => {
    const feature = e.features?.[0];
    const id = Number(feature?.properties.id);
    if (!Number.isFinite(id)) return;
    // Parked aircraft cover the airport dot; a click there opens the airport, not the pilot.
    if (
      feature?.properties.onGround &&
      map.getLayer('airports-hitbox') &&
      map.queryRenderedFeatures(e.point, { layers: ['airports-hitbox'] }).length > 0
    ) {
      return;
    }
    useMapStore.getState().setNetworkSelection({ kind: 'pilot', network, id });
  });
  // In place of the map's own step in.
  map.on('dblclick', icons, (e) => {
    const id = Number(e.features?.[0]?.properties.id);
    if (!Number.isFinite(id)) return;
    e.preventDefault();
    // Selected too, so its card is there with the way to end the view.
    useMapStore.getState().setNetworkSelection({ kind: 'pilot', network, id });
    useMapStore.getState().viewNetworkPilot({ network, id });
  });
  map.on('mouseenter', icons, () => {
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', icons, () => {
    map.getCanvas().style.cursor = '';
  });
}

/**
 * Names the pilots drawn as 3D models, which then leave the flat layers once the map is zoomed
 * in. Replaces the pilots named before; an empty list brings every icon back.
 */
export function markNetworkPilotsModelled(
  map: maplibregl.Map,
  network: NetworkId,
  pilotIds: readonly number[]
): void {
  modelled.set(network, pilotIds);
  applyModelledFilter(map, network);
}

/**
 * Puts the labels and click targets of the pilots drawn as 3D models where the models are by
 * now: the same pilots, each at its place between two position reports. Called several times
 * a second while they move; an empty list takes the layers away.
 */
export function setNetworkPilotsGliding(
  map: maplibregl.Map,
  network: NetworkId,
  pilots: NetworkPilot[]
): void {
  if (!map.getStyle()) return;
  const glide = glideIds(network);
  const flat = ids(network);
  if (pilots.length === 0) {
    for (const id of [glide.icons, glide.labels]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(glide.source)) map.removeSource(glide.source);
    return;
  }
  // The flat layers bring the icons and the colour; without them there is nothing to match.
  if (!map.getLayer(flat.icons)) return;
  safeAddGeoJSONSource(map, glide.source, createNetworkPilotGeoJSON(pilots));
  if (map.getLayer(glide.icons)) return;
  const color = map.getPaintProperty(flat.icons, 'icon-color');
  addPilotLayers(map, glide, typeof color === 'string' ? color : NETWORK_COLORS[network], true);
  listenForPilotClicks(map, network, glide.icons);
}
