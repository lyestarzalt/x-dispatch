import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { Meters } from '@/types/units';
import {
  APRON_REACH,
  EDGE_INTENSITY,
  EDGE_LIGHT,
  EDGE_LIGHT_SPACING_RAD,
  LEAD_IN_INTENSITY,
  LEAD_IN_LIGHT,
  LEAD_IN_LIGHT_SPACING,
  TAXI_LAMP_HEIGHT,
  outdoorLampsOn,
} from './outdoors';
import { POINT_LAMP_GLSL, intensityColor } from './photometry';
import type { SkyLook } from './skyLook';

/** A taxiway light's lens: about a hand across. */
const LENS_RADIUS: Meters = 0.06;

const VERTEX = /* glsl */ `
attribute vec3 color;
uniform float bufferHeight;
varying vec3 vColor;
${POINT_LAMP_GLSL}
void main() {
	vec4 seen = viewMatrix * vec4( position, 1.0 );
	gl_Position = projectionMatrix * seen;
	float depth = - seen.z;
	float radius = lampDisc( ${LENS_RADIUS.toFixed(3)}, depth, projectionMatrix[ 1 ][ 1 ] );
	gl_PointSize = 2.0 * radius / metresPerPixel( depth, projectionMatrix[ 1 ][ 1 ] );
	vColor = color / ( 3.1415927 * radius * radius );
}
`;
const FRAGMENT = /* glsl */ `
uniform float lit;
varying vec3 vColor;
void main() {
	if ( length( gl_PointCoord - 0.5 ) > 0.5 ) discard;
	gl_FragColor = vec4( vColor * lit, 1.0 );
}
`;

/**
 * The taxiway lights themselves, seen from any angle after dark: green down the lead-in line and
 * blue round the apron's edge, each at its own candela (see `LEAD_IN_INTENSITY`) over the light it
 * throws on the concrete, which the ground shader draws. One draw of points, hidden by day.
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
  const leadIn = intensityColor(
    LEAD_IN_LIGHT.toArray() as [number, number, number],
    LEAD_IN_INTENSITY
  );
  const edge = intensityColor(EDGE_LIGHT.toArray() as [number, number, number], EDGE_INTENSITY);
  const lamp = (x: Meters, z: Meters, color: [number, number, number]) => {
    positions.push(x, TAXI_LAMP_HEIGHT, z);
    colors.push(...color);
  };
  for (let out = LEAD_IN_LIGHT_SPACING / 2; out < APRON_REACH; out += LEAD_IN_LIGHT_SPACING) {
    lamp(0, doorZ - out, leadIn);
  }
  // The edge is the half circle in front of the door; behind it stands the hangar.
  for (
    let bearing = EDGE_LIGHT_SPACING_RAD / 2;
    bearing < Math.PI / 2;
    bearing += EDGE_LIGHT_SPACING_RAD
  ) {
    for (const side of [-1, 1]) {
      lamp(side * APRON_REACH * Math.sin(bearing), doorZ - APRON_REACH * Math.cos(bearing), edge);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  const material = new ShaderMaterial({
    uniforms: { lit: { value: 0 }, bufferHeight: { value: 1 } },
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
  const size = new Vector2();
  // The lamp's size in pixels needs the height of what is drawn into, which changes with the
  // quality in use and is not the canvas for a picture.
  object.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    if (uniforms.bufferHeight) {
      uniforms.bufferHeight.value = target ? target.height : renderer.getDrawingBufferSize(size).y;
    }
  };
  return {
    object,
    setSky: (sky) => {
      const on = outdoorLampsOn(sky.dark);
      if (uniforms.lit) uniforms.lit.value = on;
      object.visible = on > 0;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
