import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three';
import {
  LEAD_IN_END_Z,
  TAXIWAY,
  TAXIWAY_CENTRE_LIGHT_SPACING,
  TAXIWAY_EDGE_LIGHT_SPACING,
} from '@/lib/aircraftModel/apronLayout';
import type { SeenLamp } from '@/types/aircraftModel';
import type { Hertz, Meters, Seconds } from '@/types/units';
import {
  EDGE_INTENSITY,
  EDGE_LAMP_HEIGHT,
  EDGE_LIGHT,
  LEAD_IN_BEAM_COS,
  LEAD_IN_BEAM_RISE,
  LEAD_IN_INTENSITY,
  LEAD_IN_LAMP_HEIGHT,
  LEAD_IN_LIGHT,
  LEAD_IN_LIGHT_SPACING,
  outdoorLampsOn,
} from './outdoors';
import { POINT_LAMP_GLSL, drawnHeightPx, intensityColor, spotCone } from './photometry';
import type { SkyLook } from './skyLook';

/** A taxiway light's lens: about a hand across. */
const LENS_RADIUS: Meters = 0.06;

const VERTEX = /* glsl */ `
attribute vec3 color;
// The way the lamp shines, and the cosines its beam fades between; no way at all for a lamp
// that shines all round.
attribute vec3 axis;
uniform vec2 cone;
uniform float bufferHeight;
varying vec3 vColor;
${POINT_LAMP_GLSL}
void main() {
	vec4 seen = viewMatrix * vec4( position, 1.0 );
	gl_Position = projectionMatrix * seen;
	float depth = - seen.z;
	float radius = lampDisc( ${LENS_RADIUS.toFixed(3)}, depth, projectionMatrix[ 1 ][ 1 ] );
	gl_PointSize = 2.0 * radius / metresPerPixel( depth, projectionMatrix[ 1 ][ 1 ] );
	// Seen from outside its beam a lamp gives the eye nothing: its lens is dark from there.
	float towardsEye = dot( normalize( cameraPosition - position ), axis );
	float inBeam = dot( axis, axis ) > 0.0 ? smoothstep( cone.x, cone.y, towardsEye ) : 1.0;
	vColor = color * inBeam / ( 3.1415927 * radius * radius );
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
 * The taxiway lights themselves after dark: green down the lead-in line and the taxiway's
 * centre line and blue along its edges, each at X-Plane's own candela, height and beam (see
 * `LEAD_IN_INTENSITY`) over the light it throws on the concrete, which the ground shader draws.
 * One draw of points, hidden by day.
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
  const axes: number[] = [];
  const lamp = (
    x: Meters,
    height: Meters,
    z: Meters,
    color: [number, number, number],
    axis: [number, number, number] = [0, 0, 0]
  ) => {
    positions.push(x, height, z);
    colors.push(...color);
    axes.push(...axis);
  };
  // Each centre line fixture is two lamps back to back, one up the line and one down it: down
  // the lead-in line as far as its curves, then along the taxiway's centre line.
  const level = Math.sqrt(1 - LEAD_IN_BEAM_RISE ** 2);
  for (let out = LEAD_IN_LIGHT_SPACING / 2; out < -LEAD_IN_END_Z; out += LEAD_IN_LIGHT_SPACING) {
    for (const way of [-1, 1]) {
      lamp(0, LEAD_IN_LAMP_HEIGHT, doorZ - out, leadIn, [0, LEAD_IN_BEAM_RISE, way * level]);
    }
  }
  const taxiwayZ = doorZ + TAXIWAY.z;
  for (
    let x = TAXIWAY_CENTRE_LIGHT_SPACING / 2;
    x < TAXIWAY.halfLength;
    x += TAXIWAY_CENTRE_LIGHT_SPACING
  ) {
    for (const side of [-1, 1]) {
      for (const way of [-1, 1]) {
        lamp(side * x, LEAD_IN_LAMP_HEIGHT, taxiwayZ, leadIn, [way * level, LEAD_IN_BEAM_RISE, 0]);
      }
    }
  }
  // Blue along both edges of the taxiway.
  for (
    let x = TAXIWAY_EDGE_LIGHT_SPACING / 2;
    x < TAXIWAY.halfLength;
    x += TAXIWAY_EDGE_LIGHT_SPACING
  ) {
    for (const side of [-1, 1]) {
      for (const edgeZ of [taxiwayZ - TAXIWAY.halfWidth, taxiwayZ + TAXIWAY.halfWidth]) {
        lamp(side * x, EDGE_LAMP_HEIGHT, edgeZ, edge);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('axis', new BufferAttribute(new Float32Array(axes), 3));
  const beam = spotCone(LEAD_IN_BEAM_COS);
  const material = new ShaderMaterial({
    uniforms: {
      lit: { value: 0 },
      bufferHeight: { value: 1 },
      cone: { value: new Vector2(beam.coneCos, beam.penumbraCos) },
    },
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
  // The lamp's size in pixels needs the height of what is drawn into, which changes with the
  // quality in use and is not the canvas for a picture.
  object.onBeforeRender = (renderer) => {
    if (uniforms.bufferHeight) uniforms.bufferHeight.value = drawnHeightPx(renderer);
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

/**
 * A lamp head as seen from a distance: nothing in X-Plane's table gives a lamp's size, so each
 * is drawn as a face about this far across. Its brightness is its candela over that face, so
 * the size changes how big the point is and not how much light reaches the eye.
 */
const HEAD_RADIUS: Meters = 0.12;
/**
 * How fast an airport beacon's head turns. X-Plane's files name the dataref that turns it and
 * not its rate; a civil airport's beacon shows 24 to 30 flashes a minute from its two lamps
 * (FAA AC 150/5345-12), which is 12 to 15 turns.
 */
const BEACON_TURN_RATE: Hertz = 12 / 60;

const SEEN_VERTEX = /* glsl */ `
attribute vec3 color;
// The way the lamp shines (none for one that shows all round), and the cosine off that way at
// which it no longer shows.
attribute vec3 axis;
attribute float width;
// Frequency, phase and amplitude of a flashing lamp (see flashLevel in lightTable); a
// frequency of 0 is a steady one.
attribute vec3 flash;
// Where the vertical it turns about stands, and 1 for a lamp that turns.
attribute vec3 spin;
// 1 for a lamp lit by day as well.
attribute float byDay;
uniform float lit;
uniform float time;
uniform float bufferHeight;
varying vec3 vColor;
${POINT_LAMP_GLSL}
void main() {
	float angle = - 6.2831853 * ${BEACON_TURN_RATE.toFixed(4)} * time * spin.z;
	mat2 turned = mat2( cos( angle ), - sin( angle ), sin( angle ), cos( angle ) );
	vec3 at = position;
	at.xz = spin.xy + turned * ( position.xz - spin.xy );
	vec3 way = axis;
	way.xz = turned * axis.xz;
	vec4 seen = viewMatrix * modelMatrix * vec4( at, 1.0 );
	gl_Position = projectionMatrix * seen;
	float depth = - seen.z;
	float radius = lampDisc( ${HEAD_RADIUS.toFixed(3)}, depth, projectionMatrix[ 1 ][ 1 ] );
	gl_PointSize = 2.0 * radius / metresPerPixel( depth, projectionMatrix[ 1 ][ 1 ] );
	vec3 toEye = normalize( cameraPosition - ( modelMatrix * vec4( at, 1.0 ) ).xyz );
	float shows = 1.0;
	if ( dot( way, way ) > 0.0 && width < 1.0 ) shows = clamp( ( dot( toEye, way ) - width ) / ( 1.0 - width ), 0.0, 1.0 );
	float level = 1.0;
	if ( flash.x > 0.0 ) {
		float cycle = fract( ( time - flash.y ) * flash.x );
		if ( flash.z > 1000.0 ) {
			level = step( cycle, ( flash.z - 1000.0 ) / 1000.0 );
		} else {
			float wave = 1.0 - abs( 2.0 * cycle - 1.0 );
			level = flash.z >= 1.0 ? wave * flash.z - ( flash.z - 1.0 ) : 1.0 - flash.z + wave * flash.z;
			level = clamp( level, 0.0, 1.0 );
		}
	}
	vColor = color * shows * level * max( lit, byDay ) / ( 3.1415927 * radius * radius );
}
`;
const SEEN_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
	if ( length( gl_PointCoord - 0.5 ) > 0.5 ) discard;
	gl_FragColor = vec4( vColor, 1.0 );
}
`;

/**
 * The lamps the apron's objects carry, as the eye sees them: mast heads, obstruction lights
 * and the beacon, each at the candela, colour, beam and flash X-Plane's own table gives it
 * (see `SeenLamp`). One draw of points, in the space of the scenery they belong to.
 */
export function buildSeenLamps(lamps: SeenLamp[]): {
  object: Points;
  /** Whether any of them flashes or turns, and so needs frames while it is lit. */
  moves: boolean;
  setSky: (sky: SkyLook) => void;
  setTime: (seconds: Seconds) => void;
  dispose: () => void;
} {
  const geometry = new BufferGeometry();
  const column = (name: string, size: number, of: (lamp: SeenLamp) => number[]) =>
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(lamps.flatMap(of)), size));
  column('position', 3, (lamp) => lamp.position);
  column('color', 3, (lamp) => intensityColor(lamp.color, lamp.intensity));
  column('axis', 3, (lamp) => lamp.direction ?? [0, 0, 0]);
  column('width', 1, (lamp) => [lamp.width]);
  column('flash', 3, (lamp) => lamp.flash ?? [0, 0, 0]);
  column('spin', 3, (lamp) => (lamp.spinAbout ? [...lamp.spinAbout, 1] : [0, 0, 0]));
  column('byDay', 1, (lamp) => [lamp.byDay ? 1 : 0]);
  const material = new ShaderMaterial({
    uniforms: { lit: { value: 0 }, time: { value: 0 }, bufferHeight: { value: 1 } },
    vertexShader: SEEN_VERTEX,
    fragmentShader: SEEN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const object = new Points(geometry, material);
  object.renderOrder = 3;
  // A turning lamp is not where its point was put.
  object.frustumCulled = false;
  const { uniforms } = material;
  object.onBeforeRender = (renderer) => {
    if (uniforms.bufferHeight) uniforms.bufferHeight.value = drawnHeightPx(renderer);
  };
  const anyByDay = lamps.some((lamp) => lamp.byDay);
  return {
    object,
    moves: lamps.some((lamp) => lamp.flash !== null || lamp.spinAbout !== null),
    setSky: (sky) => {
      const on = outdoorLampsOn(sky.dark);
      if (uniforms.lit) uniforms.lit.value = on;
      object.visible = lamps.length > 0 && (on > 0 || anyByDay);
    },
    setTime: (seconds) => {
      if (uniforms.time) uniforms.time.value = seconds;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
