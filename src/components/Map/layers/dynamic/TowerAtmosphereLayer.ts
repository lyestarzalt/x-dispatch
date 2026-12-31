/**
 * The air between the tower and what it looks at, for the view from the tower: night over the
 * ground and the sky, and the haze or fog the airport's weather report gives.
 *
 * Both are one rectangle over the whole view. Night multiplies what the map has drawn so far,
 * and lies under the airfield lights, which stay as bright as they are. The haze lies over the
 * ground and its lights and under the buildings and aircraft, which fade by their own distance
 * (`setAirportBuildingSceneAir`). For each pixel it follows the line of sight to the ground,
 * taken as level at the tower's foot, and hides as much as that length of air would; above the
 * horizon it is the length of sight inside a layer of haze, so the sky clears upwards.
 */
import * as maplibregl from 'maplibre-gl';
import { Matrix4, Vector3, Vector4 } from 'three';
import { airExtinctionPerM } from '@/lib/towerView/towerView';
import type { Degrees, Meters } from '@/types/units';
import { TAXIWAY_LIGHT_LAYERS } from '../airport/AirfieldLightsLayer';
import { RUNWAY_LIGHT_LAYERS } from '../airport/RunwayLightsLayer';
import { overlayLayerBeforeId } from '../types';
import { AIRPORT_BUILDING_SCENE_LAYER_IDS } from './AirportBuildingSceneLayer';

const NIGHT_ID = 'tower-night';
const HAZE_ID = 'tower-haze';
export const TOWER_ATMOSPHERE_LAYER_IDS = [NIGHT_ID, HAZE_ID];

/** Below this the map may be a globe, whose matrix is another, and an airport is a dot. */
const MIN_ZOOM = 12;
/** How deep the haze lies over the airport: above it the sky is clear of it. */
const HAZE_TOP_M: Meters = 400;
/** The layers that stay readable above the haze, as above the buildings. */
const DRAWN_ABOVE = [
  ...AIRPORT_BUILDING_SCENE_LAYER_IDS,
  'airport-gates',
  'airport-gate-labels',
  'airport-windsocks',
];
const LIGHTS: ReadonlySet<string> = new Set([...RUNWAY_LIGHT_LAYERS, ...TAXIWAY_LIGHT_LAYERS]);

/**
 * What a chart shows and a tower window does not: stand markers, navaids, airspace and sector
 * outlines, the taxi network. Hidden in the view from the tower, where they cover the apron and
 * each costs a drawing of the ground out to the horizon.
 */
const CHART_ONLY = [
  'airport-gate',
  'airport-routing',
  'airport-tower',
  'airport-runway-ends',
  'airport-boundaries',
  'nav-',
  'vatsim-sector',
  'vatsim-tracon',
  'network-atc',
  'terrain-contours',
] as const;
/** The layers this view hid, to show again when it ends. */
const hidden = new Set<string>();

/** Hides the chart's own layers, or shows again the ones it hid. Safe to call again. */
export function setChartLayersHidden(map: maplibregl.Map, hide: boolean): void {
  if (!map.getStyle()) return;
  if (hide) {
    for (const id of map.getLayersOrder()) {
      if (!CHART_ONLY.some((prefix) => id.startsWith(prefix))) continue;
      if (map.getLayoutProperty(id, 'visibility') === 'none') continue;
      map.setLayoutProperty(id, 'visibility', 'none');
      hidden.add(id);
    }
    return;
  }
  for (const id of hidden) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  }
  hidden.clear();
}

/** What the air looks like now. */
export interface TowerAir {
  /** The tower, whose foot the ground is taken level with. */
  latitude: Degrees;
  longitude: Degrees;
  visibilityM: Meters;
  /** The haze's colour, each channel 0 to 1. */
  colour: readonly [number, number, number];
  /** What night leaves of the ground's colours, each channel 0 to 1; all 1 by day. */
  nightTint: readonly [number, number, number];
}

let air: TowerAir | null = null;

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

const NIGHT_VERTEX = `#version 300 es
in vec2 aAt;
void main() {
  gl_Position = vec4(aAt, 0.0, 1.0);
}`;
const NIGHT_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 uTint;
out vec4 colour;
void main() {
  colour = vec4(uTint, 1.0);
}`;

const HAZE_VERTEX = `#version 300 es
in vec2 aAt;
/** From the eye through this corner of the view, in metres: x east, y south, z up. */
in vec3 aSight;
out vec3 vSight;
void main() {
  vSight = aSight;
  gl_Position = vec4(aAt, 0.0, 1.0);
}`;
const HAZE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vSight;
/** The eye's height over the ground. */
uniform float uEyeUp;
uniform float uTop;
uniform float uPerMetre;
uniform vec3 uColour;
out vec4 colour;
void main() {
  vec3 sight = normalize(vSight);
  // Down to the ground, or up and out of the haze: the length of sight that is inside it.
  float air = sight.z < 0.0
    ? min(uEyeUp, uTop) / max(-sight.z, 1e-5)
    : max(uTop - uEyeUp, 0.0) / max(sight.z, 1e-5);
  float hidden = 1.0 - exp(-uPerMetre * air);
  colour = vec4(uColour * hidden, hidden);
}`;

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // Flagged now, freed with the program.
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

/** One rectangle over the whole view, drawn with the map's context left as the map expects. */
interface Rectangle {
  program: WebGLProgram;
  shape: WebGLVertexArrayObject;
  corners: WebGLBuffer;
  /** Numbers per corner: its place, then anything else the shader takes. */
  stride: number;
  data: Float32Array;
}

function rectangle(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  extra: readonly [name: string, size: number][]
): Rectangle {
  const program = compile(gl, vertex, fragment);
  const stride = 2 + extra.reduce((sum, [, size]) => sum + size, 0);
  const data = new Float32Array(CORNERS.length * stride);
  CORNERS.forEach(([x, y], i) => {
    data[i * stride] = x;
    data[i * stride + 1] = y;
  });
  const shape = gl.createVertexArray();
  const corners = gl.createBuffer();
  gl.bindVertexArray(shape);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  let offset = 0;
  for (const [name, size] of [['aAt', 2] as const, ...extra]) {
    const at = gl.getAttribLocation(program, name);
    if (at >= 0) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    }
    offset += size;
  }
  gl.bindVertexArray(null);
  return { program, shape, corners, stride, data };
}

function draw(gl: WebGL2RenderingContext, held: Rectangle): void {
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
  gl.disable(gl.CULL_FACE);
  gl.depthMask(false);
  gl.enable(gl.BLEND);
  gl.bindVertexArray(held.shape);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, CORNERS.length);
  gl.bindVertexArray(null);
}

function release(gl: WebGL2RenderingContext, held: Rectangle | null): void {
  if (!held) return;
  gl.deleteProgram(held.program);
  gl.deleteVertexArray(held.shape);
  gl.deleteBuffer(held.corners);
}

function nightLayer(): maplibregl.CustomLayerInterface {
  let held: Rectangle | null = null;
  return {
    id: NIGHT_ID,
    type: 'custom',
    onAdd(_map, gl) {
      held = rectangle(gl as WebGL2RenderingContext, NIGHT_VERTEX, NIGHT_FRAGMENT, []);
    },
    render(context) {
      const gl = context as WebGL2RenderingContext;
      if (!held || !air || air.nightTint.every((share) => share >= 1)) return;
      gl.useProgram(held.program);
      gl.uniform3f(gl.getUniformLocation(held.program, 'uTint'), ...air.nightTint);
      // What is drawn so far, times the tint; how solid it is stays as it was.
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
      draw(gl, held);
    },
    onRemove(_map, gl) {
      release(gl as WebGL2RenderingContext, held);
      held = null;
    },
  };
}

function hazeLayer(map: maplibregl.Map): maplibregl.CustomLayerInterface {
  let held: Rectangle | null = null;
  const eye = new Vector4();
  const far = new Vector4();
  return {
    id: HAZE_ID,
    type: 'custom',
    onAdd(_map, gl) {
      held = rectangle(gl as WebGL2RenderingContext, HAZE_VERTEX, HAZE_FRAGMENT, [['aSight', 3]]);
    },
    render(context, args) {
      const gl = context as WebGL2RenderingContext;
      if (!held || !air || map.getZoom() < MIN_ZOOM) return;
      const at: [number, number] = [air.longitude, air.latitude];
      const foot = maplibregl.MercatorCoordinate.fromLngLat(at, map.queryTerrainElevation(at) ?? 0);
      const metre = foot.meterInMercatorCoordinateUnits();
      // The screen back to metres about the tower's foot: x east, y south, z up.
      const toScreen = new Matrix4()
        .fromArray(args.defaultProjectionData.mainMatrix)
        .multiply(
          new Matrix4()
            .makeTranslation(foot.x, foot.y, foot.z)
            .scale(new Vector3(metre, metre, metre))
        );
      const fromScreen = toScreen.invert();
      // The eye is the one point the projection sends to no place on the screen.
      eye.set(0, 0, 1, 0).applyMatrix4(fromScreen);
      if (!(Math.abs(eye.w) > 0)) return;
      eye.divideScalar(eye.w);
      if (!(eye.z > 0)) return;
      CORNERS.forEach(([x, y], i) => {
        far.set(x, y, 1, 1).applyMatrix4(fromScreen);
        far.divideScalar(far.w);
        const from = i * held!.stride + 2;
        held!.data[from] = far.x - eye.x;
        held!.data[from + 1] = far.y - eye.y;
        held!.data[from + 2] = far.z - eye.z;
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, held.corners);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, held.data);
      gl.useProgram(held.program);
      const uniform = (name: string) => gl.getUniformLocation(held!.program, name);
      gl.uniform1f(uniform('uEyeUp'), eye.z);
      gl.uniform1f(uniform('uTop'), HAZE_TOP_M);
      gl.uniform1f(uniform('uPerMetre'), airExtinctionPerM(air.visibilityM));
      gl.uniform3f(uniform('uColour'), ...air.colour);
      // The map's colours carry their own opacity already multiplied in.
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      draw(gl, held);
    },
    onRemove(_map, gl) {
      release(gl as WebGL2RenderingContext, held);
      held = null;
    },
  };
}

/**
 * Puts the tower's air on the map, or changes it. Safe to call again after a basemap change,
 * which drops the layers: they go back where they belong.
 */
export function showTowerAtmosphere(map: maplibregl.Map, next: TowerAir): void {
  air = next;
  if (!map.getLayer(HAZE_ID)) {
    map.addLayer(
      hazeLayer(map),
      DRAWN_ABOVE.find((id) => map.getLayer(id)) ?? overlayLayerBeforeId(map)
    );
  }
  if (!map.getLayer(NIGHT_ID)) {
    // Under the lowest airfield light, and under the haze where no light is on the map.
    const under = map.getLayersOrder().find((id) => LIGHTS.has(id) || id === HAZE_ID);
    map.addLayer(nightLayer(), under);
  }
  map.triggerRepaint();
}

export function removeTowerAtmosphere(map: maplibregl.Map): void {
  air = null;
  if (!map.getStyle()) return;
  for (const id of TOWER_ATMOSPHERE_LAYER_IDS) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
}
