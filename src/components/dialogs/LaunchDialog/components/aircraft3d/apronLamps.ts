import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
} from 'three';
import type { Meters } from '@/types/units';
import {
  APRON_REACH,
  EDGE_LIGHT,
  EDGE_LIGHT_SPACING_RAD,
  LEAD_IN_LIGHT,
  LEAD_IN_LIGHT_SPACING,
} from './outdoors';
import type { SkyLook } from './skyLook';

/** A lamp is a fitting a hand across: it is drawn this many pixels wide, however far away. */
const LAMP_PX = { nearest: 9, farthest: 2.5, atOneMeter: 260 };
/** The lamps come on over this stretch of dusk (see `SkyLook.dark`), as the ground's glow does. */
const SWITCH_ON = { from: 0.35, to: 0.6 };
/** A taxiway light stands this high off the concrete. */
const LAMP_HEIGHT: Meters = 0.35;

const VERTEX = /* glsl */ `
attribute vec3 color;
uniform float pixelRatio;
varying vec3 vColor;
void main() {
	vec4 seen = viewMatrix * vec4( position, 1.0 );
	gl_Position = projectionMatrix * seen;
	gl_PointSize = pixelRatio * clamp( ${LAMP_PX.atOneMeter.toFixed(1)} / - seen.z, ${LAMP_PX.farthest.toFixed(1)}, ${LAMP_PX.nearest.toFixed(1)} );
	vColor = color;
}
`;
const FRAGMENT = /* glsl */ `
uniform float lit;
varying vec3 vColor;
void main() {
	// A bright core with a soft halo, round.
	float away = length( gl_PointCoord - 0.5 ) * 2.0;
	float glow = exp( - away * away * 9.0 ) + 0.25 * max( 0.0, 1.0 - away );
	gl_FragColor = vec4( vColor * lit * glow, 1.0 );
}
`;

/**
 * The taxiway lights themselves, seen from any angle after dark: green down the lead-in line
 * and blue round the apron's edge, each over the glow the ground shader paints under it. One
 * draw of points, hidden by day.
 *
 * @param doorZ where the door stands; the lights run out from it
 */
export function buildApronLamps(doorZ: Meters): {
  object: Points;
  setSky: (sky: SkyLook) => void;
  dispose: () => void;
} {
  const positions: number[] = [];
  const colors: number[] = [];
  const lamp = (x: Meters, z: Meters, color: Color) => {
    positions.push(x, LAMP_HEIGHT, z);
    colors.push(color.r, color.g, color.b);
  };
  for (let out = LEAD_IN_LIGHT_SPACING / 2; out < APRON_REACH; out += LEAD_IN_LIGHT_SPACING) {
    lamp(0, doorZ - out, LEAD_IN_LIGHT);
  }
  // The edge is the half circle in front of the door; behind it stands the hangar.
  for (
    let bearing = EDGE_LIGHT_SPACING_RAD / 2;
    bearing < Math.PI / 2;
    bearing += EDGE_LIGHT_SPACING_RAD
  ) {
    for (const side of [-1, 1]) {
      lamp(
        side * APRON_REACH * Math.sin(bearing),
        doorZ - APRON_REACH * Math.cos(bearing),
        EDGE_LIGHT
      );
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  const material = new ShaderMaterial({
    uniforms: { lit: { value: 0 }, pixelRatio: { value: 1 } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const object = new Points(geometry, material);
  object.renderOrder = 3;
  object.visible = false;
  const { uniforms } = material;
  // The size is in pixels of the drawing buffer, which changes with the quality in use.
  object.onBeforeRender = (renderer) => {
    if (uniforms.pixelRatio) uniforms.pixelRatio.value = renderer.getPixelRatio();
  };
  return {
    object,
    setSky: (sky) => {
      const lit = Math.min(
        1,
        Math.max(0, (sky.dark - SWITCH_ON.from) / (SWITCH_ON.to - SWITCH_ON.from))
      );
      if (uniforms.lit) uniforms.lit.value = lit * 2;
      object.visible = lit > 0;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
