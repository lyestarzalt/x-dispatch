import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Meters } from '@/types/units';
import { APRON } from './outdoors';
import type { SkyLook } from './skyLook';

/**
 * A loose flock wheeling over the far side of the apron: how many, where the middle of their
 * circling is from the door, how wide and how high they go, and a bird's wingspan.
 */
const FLOCK = {
  birds: 26,
  out: 120 as Meters,
  across: 30 as Meters,
  radius: 55 as Meters,
  lowest: 16 as Meters,
  highest: 38 as Meters,
  span: 1.3 as Meters,
};
/** Birds fly by day: they are gone once the sun is this far under the horizon (its sine). */
const ROOSTING_SUN = -0.05;
/** How much of the light on them a gull's or a pigeon's grey underside sends back. */
const FEATHERS = 0.3;

const VERTEX = /* glsl */ `
attribute vec4 bird;
attribute vec3 wing;
uniform float time;
uniform vec3 middle;
void main() {
	// Each bird goes round the flock's middle on its own ring, at its own pace and height.
	float turn = bird.x + time * ( 0.16 + 0.1 * bird.y );
	float ring = ${FLOCK.radius.toFixed(1)} * ( 0.35 + 0.65 * bird.z );
	vec3 at = middle + vec3( cos( turn ) * ring, bird.w + 2.5 * sin( time * 0.4 + bird.x * 3.0 ), sin( turn ) * ring * 0.7 );
	vec3 ahead = normalize( vec3( - sin( turn ), 0.0, cos( turn ) * 0.7 ) );
	vec3 right = vec3( ahead.z, 0.0, - ahead.x );
	// A wing is one triangle: two corners on the body, the tip beating up and down.
	float beat = sin( time * ( 7.0 + 3.0 * bird.y ) + bird.x * 11.0 );
	vec3 corner = at + ahead * wing.y + right * wing.x * ( 1.0 - 0.25 * abs( beat ) ) + vec3( 0.0, abs( wing.x ) * 0.9 * beat, 0.0 );
	gl_Position = projectionMatrix * viewMatrix * vec4( corner, 1.0 );
}
`;
const FRAGMENT = /* glsl */ `
uniform vec3 color;
void main() {
	gl_FragColor = vec4( color, 1.0 );
}
`;

/**
 * Birds over the apron, seen as dark shapes against the sky. The whole flock is one draw of
 * two triangles a bird, moved in the vertex shader from the time alone, so it costs nothing to
 * keep and nothing to update.
 *
 * @param doorZ where the door stands; the flock circles out beyond it
 */
export function buildBirds(doorZ: Meters): {
  object: Mesh;
  setSky: (sky: SkyLook, flying: boolean) => void;
  setTime: (seconds: number) => void;
  dispose: () => void;
} {
  const corners = FLOCK.birds * 6;
  const bird = new Float32Array(corners * 4);
  const wing = new Float32Array(corners * 3);
  const half = FLOCK.span / 2;
  // Tip out to the side, then the body's front and back; mirrored for the other wing.
  const shape: [number, number][] = [
    [half, -0.05],
    [0, 0.16],
    [0, -0.2],
    [-half, -0.05],
    [0, -0.2],
    [0, 0.16],
  ];
  for (let b = 0; b < FLOCK.birds; b++) {
    // Spread by the golden ratio: no two birds share a place, and none is drawn from chance.
    const spread = (b * 0.618034) % 1;
    const pace = (b * 0.381966 + 0.2) % 1;
    const ring = (b * 0.754878 + 0.1) % 1;
    const height = FLOCK.lowest + (FLOCK.highest - FLOCK.lowest) * ((b * 0.56984 + 0.3) % 1);
    shape.forEach(([x, along], corner) => {
      const i = b * 6 + corner;
      bird.set([spread * Math.PI * 2, pace, ring, height], i * 4);
      wing.set([x, along, 0], i * 3);
    });
  }
  const geometry = new BufferGeometry();
  // Never read: the corners are placed by the shader. Three needs a position to draw at all.
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners * 3), 3));
  geometry.setAttribute('bird', new BufferAttribute(bird, 4));
  geometry.setAttribute('wing', new BufferAttribute(wing, 3));
  const material = new ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      middle: { value: new Vector3(FLOCK.across, 0, doorZ - FLOCK.out) },
      color: { value: new Color(0, 0, 0) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: DoubleSide,
  });
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  const { uniforms } = material;
  return {
    object,
    setSky: (sky, flying) => {
      // Seen from below, a bird shows its underside, lit by what the ground sends back up: dark
      // feathers lit by sunlit concrete, nearly a silhouette against the sky.
      const height = Math.max(0, sky.sunDirection[1]);
      uniforms.color?.value
        .copy(sky.sun)
        .multiplyScalar(height)
        .add(sky.ambient)
        .multiply(APRON)
        .multiplyScalar(FEATHERS / Math.PI);
      object.visible = flying && sky.sunDirection[1] > ROOSTING_SUN;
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
