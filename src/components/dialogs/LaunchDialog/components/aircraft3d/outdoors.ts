import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import type { Meters } from '@/types/units';
import { DAY_SKY, type SkyLook } from './skyLook';

const APRON = new Color('#8d9094');
const TREES = new Color('#5f6b62');
const GRASS = new Color('#7f8a6c');
const TAXI_LINE = new Color('#c9a227');
/** The sodium floodlights on the hangar's front wall, seen on the apron once it is dark. */
const FLOODLIGHT = new Color('#ffb46a');
/** Concrete apron slabs are cast in squares about this size. */
const SLAB: Meters = 7.5;

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
	vDirection = mat3( modelMatrix ) * position;
	// Centred on the camera and pinned to the far plane: always behind everything, never clipped.
	gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vDirection, 1.0 );
	gl_Position.z = gl_Position.w;
}
`;
const FRAGMENT = /* glsl */ `
#define SLAB ${SLAB.toFixed(1)}
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 apron;
uniform vec3 trees;
uniform vec3 grass;
uniform vec3 taxiLine;
uniform float doorZ;
uniform vec3 floodlight;
uniform float light;
uniform float stars;
uniform float wet;
varying vec3 vDirection;

// How much of a pixel a line covers, fading out where it gets thinner than a pixel.
float stroke( float distance, float halfWidth, float pixel ) {
	return clamp( ( halfWidth - distance ) / pixel + 0.5, 0.0, 1.0 ) * min( 1.0, 2.0 * halfWidth / pixel );
}
// Smooth value noise, for cloud and for the uneven tops of the trees.
float hash( vec2 cell ) {
	return fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}
float noise( vec2 at ) {
	vec2 cell = floor( at );
	vec2 within = fract( at );
	within = within * within * ( 3.0 - 2.0 * within );
	return mix(
		mix( hash( cell ), hash( cell + vec2( 1.0, 0.0 ) ), within.x ),
		mix( hash( cell + vec2( 0.0, 1.0 ) ), hash( cell + vec2( 1.0, 1.0 ) ), within.x ),
		within.y );
}
// A band of trees seen from afar: 1 below its ragged top, 0 above.
float treeline( float around, float height, float base, float rise, float grain ) {
	float top = base + rise * ( 0.6 * noise( vec2( around * grain, 1.0 ) ) + 0.4 * noise( vec2( around * grain * 3.7, 7.0 ) ) );
	return 1.0 - smoothstep( top - fwidth( height ), top + fwidth( height ), height );
}

void main() {
	vec3 direction = normalize( vDirection );
	vec3 color;
	if ( direction.y >= 0.0 ) {
		color = mix( horizon, zenith, pow( direction.y, 0.45 ) );
		// Flat-bottomed cloud on a layer overhead, thinning out towards the horizon.
		vec2 overhead = direction.xz / ( direction.y + 0.08 );
		float cloud = 0.6 * noise( overhead * 0.9 ) + 0.3 * noise( overhead * 2.3 + 4.0 ) + 0.1 * noise( overhead * 6.1 );
		float clouded = smoothstep( 0.45, 0.8, cloud ) * smoothstep( 0.0, 0.12, direction.y );
		// Stars between the clouds: the sky cut into cells by bearing and height, a few of them
		// holding a point of light at their middle.
		vec2 onSky = vec2( atan( direction.x, direction.z ), asin( direction.y ) ) * 110.0;
		float point = 1.0 - smoothstep( 0.0, 0.16, length( fract( onSky ) - 0.5 ) );
		float lit = step( 0.985, hash( floor( onSky ) ) ) * hash( floor( onSky ) + 3.0 );
		color += vec3( 0.5 ) * stars * point * lit * ( 1.0 - clouded );
		// Cloud takes the colour of the light at the horizon, a little brighter.
		color = mix( color, horizon * 1.15 + vec3( 0.12 * light ), 0.55 * clouded );
		// Two lines of trees: a far one hazed almost into the sky, a nearer, darker one below it.
		float around = atan( direction.x, direction.z );
		color = mix( color, mix( trees * light, horizon, 0.6 ), treeline( around, direction.y, 0.006, 0.006, 60.0 ) );
		color = mix( color, mix( trees * light, horizon, 0.25 ), treeline( around, direction.y, 0.002, 0.004, 140.0 ) );
	} else {
		// Below the horizon the ray meets the apron: slabs, their joints, and the lead-in line.
		float reach = cameraPosition.y / - direction.y;
		vec2 ground = cameraPosition.xz + direction.xz * reach;
		vec2 pixel = max( fwidth( ground ), vec2( 1e-4 ) );
		vec2 inSlab = ground / SLAB;
		vec2 toJoint = ( 0.5 - abs( fract( inSlab ) - 0.5 ) ) * SLAB;
		// Each slab its own shade, worn unevenly: fades with distance before it can shimmer.
		float near = 1.0 - smoothstep( 40.0, 160.0, reach );
		float wear = 0.6 * noise( ground * 0.35 ) + 0.4 * noise( ground * 1.9 );
		color = apron * ( 1.0 + near * ( 0.16 * ( hash( floor( inSlab ) ) - 0.5 ) + 0.14 * ( wear - 0.5 ) ) );
		float joint = max( stroke( toJoint.x, 0.03, pixel.x ), stroke( toJoint.y, 0.03, pixel.y ) );
		color = mix( color, apron * 0.5, joint * 0.8 );
		float line = stroke( abs( ground.x ), 0.075, pixel.x ) * step( ground.y, doorZ );
		color = mix( color, taxiLine, line );
		// Rain leaves the concrete darker, with sheets of water that mirror the sky at a low angle.
		float sheet = wet * ( 0.35 + 0.65 * smoothstep( 0.35, 0.65, noise( ground * 0.12 ) ) );
		float glance = pow( 1.0 - clamp( - direction.y, 0.0, 1.0 ), 5.0 );
		vec3 lit = color * mix( 1.0, 0.55, wet ) * light;
		// After dark the floodlights over the door light the apron in front of it.
		float pool = ( 1.0 - light ) * exp( - length( ground - vec2( 0.0, doorZ ) ) / 11.0 );
		lit += color * floodlight * 0.22 * pool;
		color = mix( lit, horizon, sheet * ( 0.06 + 0.5 * glance ) );
		// Grass beyond the apron, then haze up to the trees.
		color = mix( color, grass * light, smoothstep( 110.0, 130.0, reach ) );
		color = mix( color, mix( trees * light, horizon, 0.5 ), smoothstep( 150.0, 900.0, reach ) );
	}
	gl_FragColor = vec4( color, 1.0 );
}
`;

/**
 * What is seen through the open door: a clouded sky, far treelines, and the concrete apron
 * with its lead-in line running out to the grass, at any hour (see `SkyLook`) and wet or dry. All of it is one shader on one shell around the camera, with no
 * textures to load, and it is only paid for on the pixels the door leaves open.
 *
 * @param doorZ where the door stands: the lead-in line runs out from there.
 */
export function buildOutdoors(doorZ: Meters): {
  object: Mesh;
  /** The hour's look, and whether rain has wetted the apron. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  dispose: () => void;
} {
  const geometry = new SphereGeometry(1, 32, 16);
  const material = new ShaderMaterial({
    uniforms: {
      zenith: { value: DAY_SKY.zenith.clone() },
      horizon: { value: DAY_SKY.horizon.clone() },
      floodlight: { value: FLOODLIGHT },
      light: { value: 1 },
      stars: { value: 0 },
      wet: { value: 0 },
      apron: { value: APRON },
      trees: { value: TREES },
      grass: { value: GRASS },
      taxiLine: { value: TAXI_LINE },
      doorZ: { value: doorZ },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: BackSide,
    depthWrite: false,
  });
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  // After the hall, so the pixels the hall covers are never shaded.
  object.renderOrder = 1;
  const { uniforms } = material;
  return {
    object,
    setSky: (sky, wet) => {
      uniforms.zenith?.value.copy(sky.zenith);
      uniforms.horizon?.value.copy(sky.horizon);
      if (uniforms.light) uniforms.light.value = sky.light;
      if (uniforms.stars) uniforms.stars.value = sky.stars;
      if (uniforms.wet) uniforms.wet.value = wet ? 1 : 0;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
