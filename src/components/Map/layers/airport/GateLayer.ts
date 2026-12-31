import * as maplibregl from 'maplibre-gl';
import { ZOOM_BEHAVIORS } from '@/config/mapStyles/zoomBehaviors';
import {
  STAND_TINT,
  isWideBody,
  normalizeOperation,
  normalizeWidthCode,
} from '@/lib/airports/standIdentity';
import { labelFont } from '@/lib/map/labelFonts';
import type { ParsedAirport } from '@/types/apt';
import type { Helipad, StartupLocation } from '@/types/apt';
import { BaseLayerRenderer } from './BaseLayerRenderer';

// Gate colors - simplified X-Plane design system
// All gates use same muted color, selected uses primary cyan
const GATE_COLORS = {
  default: '#64748b', // Muted gray
  hover: '#94a3b8', // Lighter gray
  selected: '#0FB5E8', // Primary cyan
} as const;

// Gate type definitions - icons only, color is unified
const GATE_TYPES = {
  gate: { icon: 'gate-airliner' },
  cargo: { icon: 'gate-cargo' },
  tie_down: { icon: 'gate-ga' },
  hangar: { icon: 'gate-hangar' },
  fuel: { icon: 'gate-fuel' },
  helicopter: { icon: 'gate-heli' },
  helipad: { icon: 'gate-helipad' },
  misc: { icon: 'gate-ga' },
} as const;

type GateType = keyof typeof GATE_TYPES;

// SVG icons for each gate type (top-down silhouettes, 48x48 viewbox)
const GATE_ICONS: Record<string, string> = {
  // The standard airport "flight" pictogram, the shape people know from signage.
  // Airliner, wide-body and cargo share it; the ring tint and size tell them apart.
  'gate-airliner': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" transform="scale(2)" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
  </svg>`,

  'gate-widebody': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" transform="scale(2)" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
  </svg>`,

  'gate-cargo': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" transform="scale(2)" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
  </svg>`,

  // General aviation - high-wing single prop (Cessna style)
  'gate-ga': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" d="M24 6c-.8 0-1.5.7-1.5 1.5v5L8 16v2l14.5-2v16l-5 4v2l6.5-1.5 6.5 1.5v-2l-5-4V16L40 18v-2l-14.5-3.5v-5c0-.8-.7-1.5-1.5-1.5z"/>
    <circle fill="white" cx="24" cy="8" r="2"/>
  </svg>`,

  // Hangar - building with roof
  'gate-hangar': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" d="M24 8L8 18v22h32V18L24 8zm0 4l12 8v16H12V20l12-8z"/>
    <rect fill="white" x="18" y="28" width="12" height="10" opacity="0.5"/>
  </svg>`,

  // Fuel - fuel pump/droplet
  'gate-fuel': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <path fill="white" d="M24 6c-1 0-1.8.5-2.3 1.2L12 22c-2 3-3 6-3 9 0 7 6.7 13 15 13s15-6 15-13c0-3-1-6-3-9L26.3 7.2C25.8 6.5 25 6 24 6zm0 6l8 12c1.3 2 2 4 2 6 0 5-4.5 9-10 9s-10-4-10-9c0-2 .7-4 2-6l8-12z"/>
    <circle fill="white" cx="24" cy="32" r="4" opacity="0.6"/>
  </svg>`,

  // Helicopter - rotor disk with body
  'gate-heli': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <circle fill="white" cx="24" cy="20" r="14" opacity="0.3" stroke="white" stroke-width="2"/>
    <ellipse fill="white" cx="24" cy="24" rx="4" ry="8"/>
    <path fill="white" d="M20 32h8l2 8h-12l2-8z"/>
    <rect fill="white" x="14" y="38" width="20" height="3" rx="1"/>
    <line stroke="white" stroke-width="2" x1="24" y1="6" x2="24" y2="34"/>
    <line stroke="white" stroke-width="2" x1="10" y1="20" x2="38" y2="20"/>
  </svg>`,

  // Helipad - H letter with bold arrow notch at top
  'gate-helipad': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <polygon fill="white" points="24,0 32,10 18,10"/>
    <path fill="white" d="M14 14v28h5.5V30h9v12H34V14h-5.5v12h-9V14z"/>
  </svg>`,

  // Helipad square background (SDF)
  'gate-helipad-bg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
    <rect fill="white" x="2" y="2" width="44" height="44" rx="6"/>
  </svg>`,
};

type Expr = maplibregl.ExpressionSpecification;

const GATE_SOURCE_ID = 'airport-gates';
const RING_LAYER_ID = 'airport-gates-ring';
const ICON_LAYER_ID = 'airport-gates';
const LABEL_LAYER_ID = 'airport-gate-labels';

/**
 * A gate the panel's gate search leaves out is all but gone (its name hidden), and a match
 * is a larger white disc with a dark aircraft and a dark rim: an apron is full of lines
 * and lights, so anything subtler cannot be told apart.
 */
const SEARCH_FADE = { ring: 0.07, icon: 0.1, label: 0 } as const;
const SEARCH_MATCH = {
  fill: '#ffffff',
  ink: '#0f172a',
  strokeWidth: 3,
  extraRadius: 5,
} as const;

const OPERATION_TINT: Expr = [
  'match',
  ['get', 'operation'],
  'airline',
  STAND_TINT.airline,
  'cargo',
  STAND_TINT.cargo,
  'general_aviation',
  STAND_TINT.general_aviation,
  'military',
  STAND_TINT.military,
  GATE_COLORS.default,
];

/**
 * Gate indices the gate search matches, per map. Kept here so drawing the airport again
 * (a style change) keeps the fade without the hook having to notice.
 */
const searchMatches = new WeakMap<maplibregl.Map, readonly number[]>();

const IS_SELECTED: Expr = ['boolean', ['feature-state', 'selected'], false];
const IS_HOVERED: Expr = ['boolean', ['feature-state', 'hover'], false];
/** Behind a building as the map is looked at now (`setGatesCovered`). */
const IS_COVERED: Expr = ['boolean', ['feature-state', 'covered'], false];

/** The gates a building hides, per map: kept so drawing the airport again hides them again. */
const coveredGates = new WeakMap<maplibregl.Map, readonly number[]>();

/** An opacity that is 0 for a gate behind a building, unless it is the selected one. */
function unlessCovered(opacity: Expr | number): Expr {
  return ['case', IS_SELECTED, opacity, IS_COVERED, 0, opacity];
}

/**
 * Hides the gates a building stands in front of, by their index, and shows the rest again.
 * The selected gate always shows.
 */
export function setGatesCovered(map: maplibregl.Map, covered: readonly number[]): void {
  const before = coveredGates.get(map) ?? [];
  coveredGates.set(map, covered);
  if (!map.getStyle() || !map.getSource(GATE_SOURCE_ID)) return;
  const now = new Set(covered);
  for (const id of before) {
    if (!now.has(id)) map.setFeatureState({ source: GATE_SOURCE_ID, id }, { covered: false });
  }
  for (const id of covered) map.setFeatureState({ source: GATE_SOURCE_ID, id }, { covered: true });
}

function isMatch(matches: readonly number[]): Expr {
  return ['in', ['id'], ['literal', [...matches]]];
}

/** `normal` for the selected gate, the matches and every helipad; `faded` for the rest. */
function fadeUnlessMatch(
  matches: readonly number[] | undefined,
  normal: Expr | number,
  faded: number
): Expr | number {
  if (!matches) return normal;
  return [
    'case',
    IS_SELECTED,
    normal,
    ['==', ['get', 'locationType'], 'helipad'],
    normal,
    isMatch(matches),
    normal,
    faded,
  ];
}

/** Ring radius by zoom; a search match is drawn larger. */
function gateRingRadius(matches: readonly number[] | undefined): Expr {
  const minZoom = ZOOM_BEHAVIORS.startupLocations.minZoom;
  const at = (radius: number): Expr | number =>
    matches ? ['case', isMatch(matches), radius + SEARCH_MATCH.extraRadius, radius] : radius;
  return ['interpolate', ['linear'], ['zoom'], minZoom, at(10), minZoom + 2, at(14), 19, at(22)];
}

/** The paint values the gate search changes, for one set of matches (undefined: no search). */
export function gateSearchPaint(matches: readonly number[] | undefined) {
  const ringOpacity: Expr = matches
    ? ['case', IS_SELECTED, 0.95, isMatch(matches), 1, IS_HOVERED, 0.85, 0.7]
    : ['case', IS_SELECTED, 0.95, IS_HOVERED, 0.85, 0.7];
  const strokeWidth: Expr = matches
    ? ['case', IS_SELECTED, 2.5, isMatch(matches), SEARCH_MATCH.strokeWidth, IS_HOVERED, 1.5, 1]
    : ['case', IS_SELECTED, 2.5, IS_HOVERED, 1.5, 1];
  const strokeColor: Expr = matches
    ? [
        'case',
        IS_SELECTED,
        GATE_COLORS.selected,
        isMatch(matches),
        SEARCH_MATCH.ink,
        IS_HOVERED,
        '#ffffff',
        GATE_COLORS.hover,
      ]
    : ['case', IS_SELECTED, GATE_COLORS.selected, IS_HOVERED, '#ffffff', GATE_COLORS.hover];
  const ringColor: Expr = matches
    ? [
        'case',
        IS_SELECTED,
        GATE_COLORS.selected,
        isMatch(matches),
        SEARCH_MATCH.fill,
        IS_HOVERED,
        GATE_COLORS.hover,
        OPERATION_TINT,
      ]
    : ['case', IS_SELECTED, GATE_COLORS.selected, IS_HOVERED, GATE_COLORS.hover, OPERATION_TINT];
  // The aircraft inside the disc: dark on a white match, white everywhere else.
  const iconColor: Expr | string = matches
    ? [
        'case',
        IS_SELECTED,
        '#ffffff',
        ['==', ['get', 'locationType'], 'helipad'],
        '#ffffff',
        isMatch(matches),
        SEARCH_MATCH.ink,
        '#ffffff',
      ]
    : '#ffffff';
  return {
    ring: {
      'circle-color': ringColor,
      'circle-opacity': unlessCovered(fadeUnlessMatch(matches, ringOpacity, SEARCH_FADE.ring)),
      'circle-stroke-opacity': unlessCovered(fadeUnlessMatch(matches, 1, SEARCH_FADE.ring)),
      'circle-stroke-width': strokeWidth,
      'circle-stroke-color': strokeColor,
      'circle-radius': gateRingRadius(matches),
    },
    icon: {
      'icon-color': iconColor,
      'icon-opacity': unlessCovered(fadeUnlessMatch(matches, 1, SEARCH_FADE.icon)),
    },
    label: { 'text-opacity': unlessCovered(fadeUnlessMatch(matches, 1, SEARCH_FADE.label)) },
  } as const;
}

/**
 * Fades the gates a search leaves out and rings the ones it matches, like a browser's find.
 * `null` ends the search and puts every gate back.
 */
export function setGateSearchMatches(map: maplibregl.Map, matches: readonly number[] | null): void {
  if (matches) searchMatches.set(map, matches);
  else searchMatches.delete(map);
  if (!map.getStyle()) return;

  const paint = gateSearchPaint(matches ?? undefined);
  type PaintArgs = Parameters<maplibregl.Map['setPaintProperty']>;
  const byLayer: [string, Record<string, unknown>][] = [
    [RING_LAYER_ID, paint.ring],
    [ICON_LAYER_ID, paint.icon],
    [LABEL_LAYER_ID, paint.label],
  ];
  for (const [layerId, properties] of byLayer) {
    if (!map.getLayer(layerId)) continue;
    for (const [name, value] of Object.entries(properties)) {
      map.setPaintProperty(layerId, name as PaintArgs[1], value as PaintArgs[2]);
    }
  }
}

export class GateLayer extends BaseLayerRenderer {
  layerId = 'airport-gates';
  sourceId = 'airport-gates';
  additionalLayerIds = ['airport-gate-labels', 'airport-gates-ring', 'airport-gates-helipad-bg'];

  hasData(airport: ParsedAirport): boolean {
    const hasGates = airport.startupLocations && airport.startupLocations.length > 0;
    const hasHelipads = airport.helipads && airport.helipads.length > 0;
    return hasGates || hasHelipads;
  }

  render(map: maplibregl.Map, airport: ParsedAirport): void {
    if (!this.hasData(airport)) return;

    this.loadGateIcons(map);

    const geoJSON = this.createGeoJSON(airport.startupLocations, airport.helipads);
    this.addSource(map, geoJSON);
    // A new source has no memory of which gates a building hides.
    for (const id of coveredGates.get(map) ?? []) {
      map.setFeatureState({ source: this.sourceId, id }, { covered: true });
    }

    const minZoom = ZOOM_BEHAVIORS.startupLocations.minZoom;
    const searchPaint = gateSearchPaint(searchMatches.get(map));

    // Ring layer with unified colors (bottom) — excludes helipads
    this.addLayer(map, {
      id: 'airport-gates-ring',
      type: 'circle',
      source: this.sourceId,
      minzoom: minZoom,
      filter: ['!=', ['get', 'locationType'], 'helipad'],
      paint: {
        ...searchPaint.ring,
      },
    });

    // Helipad square background layer
    this.addLayer(map, {
      id: 'airport-gates-helipad-bg',
      type: 'symbol',
      source: this.sourceId,
      minzoom: minZoom,
      filter: ['==', ['get', 'locationType'], 'helipad'],
      layout: {
        'icon-image': 'gate-helipad-bg',
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          minZoom,
          0.45,
          minZoom + 2,
          0.65,
          19,
          1.0,
        ],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          GATE_COLORS.selected,
          ['boolean', ['feature-state', 'hover'], false],
          GATE_COLORS.hover,
          GATE_COLORS.default,
        ],
        'icon-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.95,
          ['boolean', ['feature-state', 'hover'], false],
          0.85,
          0.7,
        ],
      },
    });

    // Icon layer with type-based icons
    this.addLayer(map, {
      id: this.layerId,
      type: 'symbol',
      source: this.sourceId,
      minzoom: minZoom,
      layout: {
        'icon-image': ['get', 'iconName'],
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          minZoom,
          ['*', ['get', 'iconScale'], 0.24],
          minZoom + 2,
          ['*', ['get', 'iconScale'], 0.46],
          19,
          ['*', ['get', 'iconScale'], 0.68],
        ],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        ...searchPaint.icon,
      },
    });

    // Labels
    this.addLayer(map, {
      id: 'airport-gate-labels',
      type: 'symbol',
      source: this.sourceId,
      minzoom: minZoom,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': labelFont(map, 'bold'),
        'text-size': ['interpolate', ['linear'], ['zoom'], minZoom, 9, 17, 12, 19, 14],
        'text-offset': [0, 1.8],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          GATE_COLORS.selected,
          '#e2e8f0',
        ],
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.5,
        ...searchPaint.label,
      },
    });
  }

  private loadGateIcons(map: maplibregl.Map): void {
    for (const [iconName, svgContent] of Object.entries(GATE_ICONS)) {
      const img = new Image(48, 48);
      img.onload = () => {
        // The map keeps images across airports; replace in place so an updated glyph shows.
        if (map.hasImage(iconName)) map.updateImage(iconName, img);
        else map.addImage(iconName, img, { sdf: true });
      };
      img.onerror = () => {
        window.appAPI.log.warn(`[GateLayer] Failed to load ${iconName} SVG`);
      };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgContent);
    }
  }

  private createGeoJSON(
    locations: StartupLocation[],
    helipads: Helipad[]
  ): GeoJSON.FeatureCollection {
    const locationFeatures = (locations || []).map((location, index) => {
      const gateType = this.normalizeGateType(location.location_type, location.airplane_types);
      const widthCode = normalizeWidthCode(location.icaoWidthCode);
      const operation = normalizeOperation(location.operationType);
      const iconName =
        gateType === 'gate' && isWideBody(widthCode) ? 'gate-widebody' : GATE_TYPES[gateType].icon;

      return {
        type: 'Feature' as const,
        id: index,
        geometry: {
          type: 'Point' as const,
          coordinates: [location.longitude, location.latitude],
        },
        properties: {
          id: index,
          name: location.name,
          locationType: location.location_type,
          gateType,
          heading: location.heading,
          airplaneTypes: location.airplane_types,
          iconScale: this.getIconScale(widthCode ?? location.airplane_types),
          iconName,
          latitude: location.latitude,
          longitude: location.longitude,
          // 1301 metadata
          icaoWidthCode: widthCode,
          operation,
          airlines: location.airlines?.join(','),
        },
      };
    });

    const helipadFeatures = (helipads || []).map((helipad, index) => {
      const typeConfig = GATE_TYPES.helipad;
      const featureId = locationFeatures.length + index;
      //TODO MOVE HELIPADS TO SEPARATE LAYER? FOR NOW JUST REUSE GATE LAYER WITH DIFFERENT ICON AND TYPE
      return {
        type: 'Feature' as const,
        id: featureId,
        geometry: {
          type: 'Point' as const,
          coordinates: [helipad.longitude, helipad.latitude],
        },
        properties: {
          id: featureId,
          name: helipad.name,
          locationType: 'helipad',
          gateType: 'helipad' as GateType,
          helipadIndex: index,
          startRow: helipad.startRow,
          heading: helipad.heading,
          airplaneTypes: 'F',
          iconScale: 1.0,
          iconName: typeConfig.icon,
          latitude: helipad.latitude,
          longitude: helipad.longitude,
        },
      };
    });

    return {
      type: 'FeatureCollection',
      features: [...locationFeatures, ...helipadFeatures],
    };
  }

  private normalizeGateType(locationType: string, airplaneTypes: string): GateType {
    const type = locationType?.toLowerCase() || '';

    // Check for helicopter first (airplane_types contains F)
    if (airplaneTypes?.toUpperCase().includes('F') && !airplaneTypes.match(/[A-E]/i)) {
      return 'helicopter';
    }

    // Map location types
    if (type.includes('gate') || type.includes('jet_bridge')) return 'gate';
    if (type.includes('cargo')) return 'cargo';
    if (type.includes('tie_down') || type.includes('tiedown')) return 'tie_down';
    if (type.includes('hangar')) return 'hangar';
    if (type.includes('fuel')) return 'fuel';
    if (type.includes('misc')) return 'misc';

    // Default based on aircraft size
    const types = airplaneTypes?.toUpperCase() || '';
    if (types.match(/[ABC]/)) return 'gate'; // Large aircraft = gate
    return 'tie_down'; // Small aircraft = tie-down
  }

  private getIconScale(airplaneTypes: string): number {
    if (!airplaneTypes) return 1.0;
    const types = airplaneTypes.toUpperCase();
    if (types.includes('A')) return 1.6;
    if (types.includes('B')) return 1.4;
    if (types.includes('C')) return 1.2;
    if (types.includes('D')) return 1.0;
    if (types.includes('E')) return 0.85;
    if (types.includes('F')) return 0.75;
    return 1.0;
  }
}
