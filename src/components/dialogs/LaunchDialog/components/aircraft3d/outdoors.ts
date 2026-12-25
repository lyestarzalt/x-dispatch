import {
  BackSide,
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import {
  APRON as APRON_AREA,
  LEAD_IN_END_Z,
  TAXIWAY,
  TAXIWAY_CENTRE_LIGHT_SPACING,
  TAXIWAY_EDGE_LIGHT_SPACING,
} from '@/lib/aircraftModel/apronLayout';
import { toRadians } from '@/lib/utils/geomath/sphere';
import type { Candela, Lux, Meters, Nits } from '@/types/units';
import { PHASE_GLSL, type Rgb, SKY_VIEW, SUN_RADIUS } from './atmosphere';
import {
  BRIGHTEST_STORED,
  intensityColor,
  luxInScene,
  nightLit,
  nitsInScene,
  spotCone,
} from './photometry';
import type { SkyLook } from './skyLook';

/** How much of the light that falls on them these send back, by colour. */
export const APRON = new Color('#8d9094');
const TREES = new Color('#5f6b62');
export const GRASS = new Color('#7f8a6c');
const TAXI_LINE = new Color('#c9a227');
/**
 * Taxiway lights after dark, as X-Plane's `lights.txt` gives them (`taxi_g`, `taxi_b`) and its
 * light objects place them (`inset_centerline_twy_GG.obj`, `elevated_edge_twy_B.obj`): colour as
 * linear red, green, blue, intensity on the lamp's axis, and the lens's height off the concrete.
 * A green centre line light is set flush in the pavement and shines along the line both ways, a
 * little above level, in a beam of this half angle's cosine; a blue edge light stands on a
 * stalk and shines all round.
 */
export const LEAD_IN_LIGHT = new Color(0, 1.36, 0.35);
export const EDGE_LIGHT = new Color(0.34, 0.34, 9.5);
export const LEAD_IN_INTENSITY: Candela = 130;
export const EDGE_INTENSITY: Candela = 15;
export const LEAD_IN_LAMP_HEIGHT: Meters = 0.015;
export const EDGE_LAMP_HEIGHT: Meters = 0.44;
/** How far above level the centre line light's beam points, as the sine of the angle. */
export const LEAD_IN_BEAM_RISE = 0.087;
export const LEAD_IN_BEAM_COS = 0.866;
/** The taxiway lights and the floodlights come on over this stretch of dusk (see `SkyLook.dark`). */
const SWITCH_ON = { from: 0.35, to: 0.6 };
/** How far the outdoor lamps are on at this darkness: 0 off by day, 1 at full by night. */
export function outdoorLampsOn(dark: number): number {
  return Math.min(1, Math.max(0, (dark - SWITCH_ON.from) / (SWITCH_ON.to - SWITCH_ON.from)));
}
/** A floodlight on the hangar's front wall, as X-Plane gives it, where the outdoors is drawn. */
export interface Floodlight {
  position: [Meters, Meters, Meters];
  direction: [number, number, number];
  color: [number, number, number];
  intensity: Candela;
  /** The cosine of the beam's half angle, as X-Plane's light table gives it. */
  beamCos: number;
}
/** The apron is lit by this many of the floodlights at most: each is paid for on every pixel of it. */
export const MOST_FLOODS = 16;
/**
 * A beam from inside the hall, the aircraft's landing or taxi light, where the outdoors is drawn:
 * its light in scene units, colour and candela in one, and the cosines its cone ends and begins
 * to fade at, as three.js's own spotlight has them.
 */
export interface ApronBeam {
  position: [Meters, Meters, Meters];
  direction: [number, number, number];
  light: [number, number, number];
  coneCos: number;
  penumbraCos: number;
}
/** The apron is lit by this many of the aircraft's beams at most, as the hall is. */
export const MOST_APRON_BEAMS = 8;
/** The doorway a beam from inside has to pass: its two sides across the hall, and its height. */
export interface Doorway {
  left: Meters;
  right: Meters;
  height: Meters;
}
/** A lamp's lens is a hand across: the edge of the door's shadow in its beam is this soft. */
const DOOR_SHADOW_EDGE: Meters = 0.05;
/** A green light every so often along the lead-in line. */
export const LEAD_IN_LIGHT_SPACING: Meters = 15;
/**
 * The cloud layer is drawn a unit overhead; this turns the wind's metres into that unit, a few
 * times faster than a layer at 1500 m would drift, so that it is seen to move at all.
 */
const CLOUD_DRIFT = 3 / 1500;
/** How far out from the door a person on foot may walk. */
export const APRON_REACH: Meters = 195;
/**
 * The ground shader's twin of `apronOutside`: how far a point (from the middle of the door)
 * lies outside the concrete, negative inside it.
 */
export const APRON_OUTSIDE_GLSL = /* glsl */ `
float apronOutside( vec2 fromDoor ) {
	return max( abs( fromDoor.x ) - ${APRON_AREA.halfWidth.toFixed(1)}, max( - fromDoor.y - ${APRON_AREA.depth.toFixed(1)}, fromDoor.y - ${APRON_AREA.behind.toFixed(1)} ) );
}
`;

/** X-Plane's apron concrete, once read (see `ApronExtras`). */
export interface Pavement {
  map: Texture;
  tile: [Meters, Meters];
  wear: { map: Texture; tile: Meters } | null;
  /** The texture's average, linear: what the concrete reflects as a whole, far off and in bounce. */
  albedo: Color;
}

/**
 * X-Plane's concrete as the ground shows it: its texture near, settling far off to its average
 * (`apron`), where the tiles would show as a pattern, and darkened or lightened by X-Plane's own
 * wear. The ground and the shadows laid on it read the same, so a shadow darkens the concrete
 * that is there and not a grey of its own.
 */
export const PAVED_GLSL = /* glsl */ `
uniform sampler2D pavement;
uniform vec3 pavementSize;
uniform sampler2D pavementWear;
uniform vec2 wearSize;
vec3 pavedConcrete( vec2 ground, float reach, vec3 apron ) {
	vec3 paved = texture2D( pavement, ground / pavementSize.xy ).rgb;
	return mix( apron, paved, 1.0 - smoothstep( 60.0, 220.0, reach ) );
}
// X-Plane's own wear over its concrete: patchy stains (blue) and streaks (alpha), at the
// decal's large scale and again at one that never lines up with it, so the repeat does not
// show. It stays out to the edge, where it breaks up the one far colour.
float pavedWear( vec2 ground ) {
	if ( wearSize.y < 0.5 ) return 0.0;
	vec4 stains = texture2D( pavementWear, ground / wearSize.x );
	vec4 across = texture2D( pavementWear, ground.yx / ( wearSize.x * 2.37 ) + 0.31 );
	return 1.6 * ( stains.b - 0.58 ) + 1.6 * ( across.b - 0.58 ) + 0.9 * ( stains.a - 0.52 );
}
`;
/** The camera sees this far, past the last of the trees round the apron. */
export const SCENERY_REACH: Meters = 900;
/** Concrete apron slabs are cast in squares about this size. */
const SLAB: Meters = 7.5;
/**
 * Stars: a star as bright as Vega lights the ground with this much. Stars are drawn as small
 * discs in cells laid over the sky, this many cells to a radian, each disc this many cells
 * across to where it fades out.
 */
const BRIGHT_STAR: Lux = 2.5e-6;
const STAR_CELLS_PER_RADIAN = 110;
const STAR_FADE_CELLS = 0.16;
/**
 * The solid angle of one star's disc: its fade, 1 - smoothstep(0, r, d), summed over the disc
 * comes to 0.15 of a full disc of radius r times 2.
 */
const STAR_SOLID_ANGLE = (2 * Math.PI * STAR_FADE_CELLS ** 2 * 0.15) / STAR_CELLS_PER_RADIAN ** 2;
/** The luminance of the brightest star's disc, so that it gives `BRIGHT_STAR` all told. */
const STAR_LUMINANCE = luxInScene(BRIGHT_STAR) / STAR_SOLID_ANGLE;
/** The sine of the angle the disc's edge is from its middle. */
const DISC_SINE = Math.sin(toRadians(SUN_RADIUS));
/** The moon's disc is as wide as the sun's to within a few percent: half a degree across. */
const MOON_SINE = Math.sin(toRadians(0.259));
/**
 * The full moon high in a clear sky, averaged over its disc. The texture X-Plane ships is the
 * moon's whole surface as a map; it is taken as the surface's brightness relative to this.
 */
const FULL_MOON: Nits = 2500;

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
	vDirection = mat3( modelMatrix ) * position;
	// Centred on the camera and pinned to the far plane: always behind everything, never clipped.
	gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vDirection, 1.0 );
	gl_Position.z = gl_Position.w;
}
`;
/**
 * Rain and snow as every outdoor surface draws them over itself: streaks or flakes laid out on
 * the picture, not in the world, so they join up across the sky, the ground and what stands on
 * it, and the hall's inside stays dry.
 */
export const FALLING_GLSL = /* glsl */ `
uniform float time;
uniform float rain;
uniform float snow;
uniform float slant;
float fallingHash( vec2 cell ) {
	return fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}
// How bright the streak or flake over this pixel is; each column of the picture has its own.
float fallingGlint() {
	vec2 at = gl_FragCoord.xy + vec2( gl_FragCoord.y * slant, 0.0 );
	if ( snow > 0.0 ) {
		vec2 cell = vec2( at.x / 14.0, ( at.y + time * ( 60.0 + 40.0 * fallingHash( vec2( floor( at.x / 14.0 ), 5.0 ) ) ) ) / 14.0 );
		vec2 within = fract( cell ) - 0.5 + 0.3 * ( vec2( fallingHash( floor( cell ) ), fallingHash( floor( cell ) + 9.0 ) ) - 0.5 );
		return 0.5 * step( fallingHash( floor( cell ) + 2.0 ), 0.25 * snow ) * ( 1.0 - smoothstep( 0.05, 0.16, length( within ) ) );
	}
	if ( rain <= 0.0 ) return 0.0;
	float column = floor( at.x / 3.0 );
	float fall = fract( ( at.y + time * ( 1100.0 + 500.0 * fallingHash( vec2( column, 1.0 ) ) ) ) / 260.0 + fallingHash( vec2( column, 2.0 ) ) );
	return 0.12 * step( fallingHash( vec2( column, 3.0 ) ), 0.35 * rain ) * smoothstep( 0.0, 0.04, fall ) * ( 1.0 - smoothstep( 0.04, 0.22, fall ) );
}
`;
/** The uniforms `FALLING_GLSL` reads; one set is shared by everything drawn outdoors. */
/** How far inside the hall's walls its shadow from a floodlight is taken to start. */
const HALL_SHADOW_INSET: Meters = 1.5;
/**
 * The floodlights out there, for whatever they shine on: the ground and what stands on it are
 * lit by the same lamps, at the same candela.
 */
export const FLOODS_GLSL = /* glsl */ `
#define MOST_FLOODS ${MOST_FLOODS}
#define HALL_SHADOW_INSET ${HALL_SHADOW_INSET.toFixed(1)}
uniform float lampsOn;
uniform vec3 floodAt[ MOST_FLOODS ];
uniform vec3 floodAim[ MOST_FLOODS ];
uniform vec2 floodCone[ MOST_FLOODS ];
uniform vec3 floodLight[ MOST_FLOODS ];
uniform float doorZ;
uniform vec3 hall;
// How much of a lamp reaches a point past the hangar: 0 where the hall stands in the straight
// line between the two. The hall is taken a little smaller than it is, so that a lamp on its
// wall and the wall's own face are not in its shadow.
float pastHall( vec3 from, vec3 point ) {
	vec3 low = vec3( - hall.x + HALL_SHADOW_INSET, - 1.0, doorZ + HALL_SHADOW_INSET );
	vec3 high = vec3( hall.x - HALL_SHADOW_INSET, hall.y - HALL_SHADOW_INSET, doorZ + hall.z - HALL_SHADOW_INSET );
	vec3 towards = point - from + vec3( 1e-5 );
	vec3 one = ( low - from ) / towards;
	vec3 other = ( high - from ) / towards;
	vec3 near = min( one, other );
	vec3 far = max( one, other );
	float inside = min( min( far.x, min( far.y, far.z ) ), 1.0 ) - max( max( near.x, max( near.y, near.z ) ), 0.0 );
	return 1.0 - smoothstep( 0.0, 0.02, inside );
}
// What the floodlights throw on a face at a point, as three.js's spotlights would. Of all that
// stands out there only the hangar is taken to be in their way.
vec3 floodsOn( vec3 point, vec3 normal ) {
	vec3 thrown = vec3( 0.0 );
	if ( lampsOn <= 0.0 ) return thrown;
	for ( int i = 0; i < MOST_FLOODS; i++ ) {
		vec3 toPoint = point - floodAt[ i ];
		float squared = max( dot( toPoint, toPoint ), 1e-4 );
		vec3 along = toPoint * inversesqrt( squared );
		float inBeam = smoothstep( floodCone[ i ].x, floodCone[ i ].y, dot( along, floodAim[ i ] ) );
		float reaches = inBeam * max( - dot( along, normal ), 0.0 );
		if ( reaches > 0.0 ) thrown += floodLight[ i ] * reaches * pastHall( floodAt[ i ], point ) / squared;
	}
	return thrown * lampsOn;
}
`;
export type FloodUniforms = Record<
  'lampsOn' | 'floodAt' | 'floodAim' | 'floodCone' | 'floodLight' | 'doorZ' | 'hall',
  { value: unknown }
>;
export type FallingUniforms = Record<'time' | 'rain' | 'snow' | 'slant', { value: number }>;
/** Snow lying on the grass. */
const SNOW = new Color('#dfe4ea');
const FRAGMENT = /* glsl */ `
#define SLAB ${SLAB.toFixed(1)}
#define APRON_REACH ${APRON_REACH.toFixed(1)}
#define LEAD_IN_SPACING ${LEAD_IN_LIGHT_SPACING.toFixed(1)}
#define LEAD_IN_END ${LEAD_IN_END_Z.toFixed(1)}
#define TAXIWAY_Z ${TAXIWAY.z.toFixed(1)}
#define TAXIWAY_HALF ${TAXIWAY.halfWidth.toFixed(2)}
#define TAXIWAY_REACH ${TAXIWAY.halfLength.toFixed(1)}
#define EDGE_SPACING ${TAXIWAY_EDGE_LIGHT_SPACING.toFixed(1)}
#define CENTRE_SPACING ${TAXIWAY_CENTRE_LIGHT_SPACING.toFixed(1)}
#define TABLE_WIDTH ${SKY_VIEW.width.toFixed(1)}
#define TABLE_HEIGHT ${SKY_VIEW.height.toFixed(1)}
#define DISC_SINE ${DISC_SINE.toFixed(6)}
#define MOON_SINE ${MOON_SINE.toFixed(6)}
#define FULL_MOON ${nitsInScene(FULL_MOON).toExponential(4)}
#define BRIGHTEST_DISC ${BRIGHTEST_STORED.toFixed(1)}
#define STAR_CELLS ${STAR_CELLS_PER_RADIAN.toFixed(1)}
#define STAR_FADE ${STAR_FADE_CELLS.toFixed(3)}
#define STAR_LUMINANCE ${STAR_LUMINANCE.toExponential(4)}
#define LEAD_IN_HEIGHT ${LEAD_IN_LAMP_HEIGHT.toFixed(3)}
#define EDGE_HEIGHT ${EDGE_LAMP_HEIGHT.toFixed(2)}
#define LEAD_IN_RISE ${LEAD_IN_BEAM_RISE.toFixed(3)}
#define LEAD_IN_CONE vec2( ${spotCone(LEAD_IN_BEAM_COS).coneCos.toFixed(4)}, ${spotCone(LEAD_IN_BEAM_COS).penumbraCos.toFixed(4)} )
#define MOST_BEAMS ${MOST_APRON_BEAMS}
#define DOOR_SHADOW_EDGE ${DOOR_SHADOW_EDGE.toFixed(3)}
uniform sampler2D airTable;
uniform sampler2D hazeTable;
uniform vec3 sunDirection;
uniform vec3 sun;
uniform vec3 ambient;
uniform float extinction;
uniform float skyDrawnElsewhere;
uniform vec3 lowSky;
uniform vec3 cloud;
uniform vec3 night;
uniform float cover;
uniform vec3 apron;
uniform vec3 trees;
uniform vec3 grass;
uniform vec3 snowCover;
uniform vec3 taxiLine;
${FLOODS_GLSL}
uniform vec3 beamAt[ MOST_BEAMS ];
uniform vec3 beamAim[ MOST_BEAMS ];
uniform vec2 beamCone[ MOST_BEAMS ];
uniform vec3 beamLight[ MOST_BEAMS ];
uniform float beamsLit;
// The doorway: its two sides, its height, and how far the door stands open.
uniform vec4 doorway;
uniform float wet;
uniform vec2 drift;
${FALLING_GLSL}
uniform vec3 leadInLight;
uniform vec3 edgeLight;
// X-Plane's own moon map and apron concrete, once read from the installation (z and w say so).
uniform sampler2D moonMap;
uniform vec4 moonDirection;
${PAVED_GLSL}
// X-Plane's taxi line paint: the strip of its texture (left, right), and the ground the whole
// texture covers across the line and along it; nothing across when it is not there.
uniform sampler2D linePaint;
uniform vec4 lineStrip;
varying vec3 vDirection;
${PHASE_GLSL}
${APRON_OUTSIDE_GLSL}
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
// The clear sky in a direction above the horizon, read from the two tables (see skyView).
vec3 clearSky( vec3 direction ) {
	float up = sqrt( clamp( asin( direction.y ) / 1.5707963, 0.0, 1.0 ) );
	vec2 flatView = normalize( direction.xz + vec2( 0.0, 1e-5 ) );
	vec2 flatSun = normalize( sunDirection.xz + vec2( 0.0, -1e-5 ) );
	float round = acos( clamp( dot( flatView, flatSun ), -1.0, 1.0 ) ) / 3.1415927;
	vec2 cell = vec2(
		( round * ( TABLE_WIDTH - 1.0 ) + 0.5 ) / TABLE_WIDTH,
		clamp( up, 0.5 / TABLE_HEIGHT, 1.0 - 0.5 / TABLE_HEIGHT ) );
	float cosine = dot( direction, sunDirection );
	return texture2D( airTable, cell ).rgb + texture2D( hazeTable, cell ).rgb * hazePhase( cosine ) + night;
}
// The light a lamp throws on level ground here, as three.js's spotlight would.
vec3 lampOn( vec3 at, vec3 aim, vec2 cone, vec3 light, vec3 point ) {
	vec3 toPoint = point - at;
	float squared = max( dot( toPoint, toPoint ), 1e-4 );
	vec3 along = toPoint * inversesqrt( squared );
	float inBeam = smoothstep( cone.x, cone.y, dot( along, aim ) );
	return light * inBeam * max( - along.y, 0.0 ) / squared;
}
// How much of a lamp's light reaches a point on the ground past the hall's front wall: all of it
// from a lamp that is itself outside, and from one inside what passes the doorway as far as the
// door stands open (its leaves close from both sides on the middle).
float throughDoor( vec3 from, vec3 point ) {
	if ( from.z <= doorZ ) return 1.0;
	if ( point.z >= doorZ ) return 0.0;
	vec3 at = mix( from, point, ( from.z - doorZ ) / ( from.z - point.z ) );
	float middle = 0.5 * ( doorway.x + doorway.y );
	float gap = 0.5 * ( doorway.y - doorway.x ) * doorway.w;
	return smoothstep( 0.0, DOOR_SHADOW_EDGE, gap - abs( at.x - middle ) ) * step( at.y, doorway.z );
}
// Whether the hangar stands between a point on the ground and the sun: 1 in the open, 0 in its shadow.
float clearOfHall( vec2 ground ) {
	if ( sunDirection.y <= 0.0 ) return 1.0;
	vec3 from = vec3( ground.x, 0.0, ground.y );
	vec3 low = vec3( - hall.x, 0.0, doorZ );
	vec3 high = vec3( hall.x, hall.y, doorZ + hall.z );
	vec3 towards = sunDirection + vec3( 1e-5 );
	vec3 one = ( low - from ) / towards;
	vec3 other = ( high - from ) / towards;
	vec3 near = min( one, other );
	vec3 far = max( one, other );
	float inside = min( far.x, min( far.y, far.z ) ) - max( max( near.x, max( near.y, near.z ) ), 0.0 );
	// The sun is a disc, so the edge of the shadow is soft, more so the further it is thrown.
	return 1.0 - smoothstep( 0.0, 0.6, inside );
}

void main() {
	vec3 direction = normalize( vDirection );
	// The sky just above the horizon in this direction: what distance fades into.
	bool layered = skyDrawnElsewhere > 0.5;
	vec3 horizon = layered ? lowSky : mix( clearSky( normalize( vec3( direction.x, 0.03, direction.z ) ) ), cloud, cover );
	// With the clear sky drawn behind this (see LibrarySky), only what stands in front of it is
	// drawn here, and veil says how much of it each pixel hides.
	float veil = layered ? 0.0 : 1.0;
	vec3 onGround = sun * max( sunDirection.y, 0.0 );
	vec3 color;
	if ( direction.y >= 0.0 ) {
		color = layered ? vec3( 0.0 ) : clearSky( direction );
		// Flat-bottomed cloud on a layer overhead: scattered when there is little of it, a deck
		// from horizon to horizon when the sky is covered.
		vec2 overhead = direction.xz / ( direction.y + 0.08 ) - drift;
		float puff = 0.6 * noise( overhead * 0.9 ) + 0.3 * noise( overhead * 2.3 + 4.0 ) + 0.1 * noise( overhead * 6.1 );
		float from = mix( 0.85, -0.4, cover );
		float clouded = smoothstep( from, from + 0.35, puff ) * mix( smoothstep( 0.0, 0.12, direction.y ), 1.0, cover );
		// Stars between the clouds: the sky cut into cells by bearing and height, a few of them
		// holding a point of light at their middle.
		// Each lit cell a star of its own brightness, the brightest as Vega. By day the sky
		// itself is thousands of times brighter, and they do not show.
		vec2 onSky = vec2( atan( direction.x, direction.z ), asin( direction.y ) ) * STAR_CELLS;
		float point = 1.0 - smoothstep( 0.0, STAR_FADE, length( fract( onSky ) - 0.5 ) );
		float lit = step( 0.985, hash( floor( onSky ) ) ) * hash( floor( onSky ) + 3.0 );
		color += vec3( STAR_LUMINANCE ) * point * lit;
		// The moon: a sphere lit by the same sun, so its phase and the tilt of its lit edge follow
		// from where the two stand. The Moon's dust sends light back the way it came, which is
		// why a full moon is evenly bright to its edge (the Lommel-Seeliger law).
		if ( moonDirection.w > 0.5 && dot( direction, moonDirection.xyz ) > 0.0 ) {
			vec3 east = normalize( cross( vec3( 0.0, 1.0, 0.0 ), moonDirection.xyz ) );
			vec3 north = cross( moonDirection.xyz, east );
			vec2 onDisc = vec2( dot( direction, east ), dot( direction, north ) ) / MOON_SINE;
			float fromMiddle = dot( onDisc, onDisc );
			if ( fromMiddle < 1.0 ) {
				float towardsEye = sqrt( 1.0 - fromMiddle );
				vec3 surface = east * onDisc.x + north * onDisc.y - moonDirection.xyz * towardsEye;
				float lit = max( dot( surface, sunDirection ), 0.0 );
				vec2 onMap = vec2( 0.5 + atan( onDisc.x, towardsEye ) / 6.2831853, 0.5 + asin( clamp( onDisc.y, -1.0, 1.0 ) ) / 3.1415927 );
				vec3 face = texture2D( moonMap, onMap ).rgb * 2.0 * lit / ( lit + towardsEye );
				float rim = smoothstep( 1.0, 1.0 - 2.0 * fwidth( fromMiddle ), fromMiddle );
				// By day the sky in front of it is as bright as the moon's dark side; by night it is black.
				color = mix( color, color + face * FULL_MOON, rim );
			}
		}
		// The sun's own disc, dimmed and reddened by the air like the light it gives. Where a pixel
		// is wider than the disc (the exposure meter's small views), the disc is drawn a pixel wide
		// and its light spread over it, so the light it gives stays the same.
		float fromSun = length( cross( direction, sunDirection ) );
		float edge = max( fwidth( fromSun ), 1e-6 );
		float reach = max( DISC_SINE, edge );
		float disc = ( 1.0 - smoothstep( reach - edge, reach + edge, fromSun ) ) * step( 0.0, dot( direction, sunDirection ) );
		color += min( sun / ( 3.1415927 * reach * reach ), vec3( BRIGHTEST_DISC ) ) * disc;
		// Thin cloud lets some of the sky through; its underside is uneven.
		color = mix( color, cloud * ( 0.85 + 0.3 * puff ), mix( 0.6, 1.0, cover ) * clouded );
		veil = mix( veil, 1.0, mix( 0.6, 1.0, cover ) * clouded );
		// Two lines of trees: a far one hazed almost into the sky, a nearer, darker one below it.
		vec3 leaves = trees * ( onGround + ambient ) / 3.1415927;
		float around = atan( direction.x, direction.z );
		color = mix( color, mix( leaves, horizon, 0.6 ), treeline( around, direction.y, 0.006, 0.006, 60.0 ) );
		color = mix( color, mix( leaves, horizon, 0.25 ), treeline( around, direction.y, 0.002, 0.004, 140.0 ) );
		veil = mix( veil, 1.0, treeline( around, direction.y, 0.006, 0.006, 60.0 ) );
		veil = mix( veil, 1.0, treeline( around, direction.y, 0.002, 0.004, 140.0 ) );
	} else {
		veil = 1.0;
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
		// X-Plane's concrete, with its own slabs and joints, in place of the drawn ones; far off,
		// where its tiles would show as a pattern, it settles to the apron's one colour.
		if ( pavementSize.z > 0.5 ) color = pavedConcrete( ground, reach, apron );
		vec2 fromHangar = ground - vec2( 0.0, doorZ );
		float worn = pavedWear( ground );
		// Rubber and oil where every aircraft runs: down the lead-in line from the door and along
		// the taxiway's centre line, in streaks the way the wheels go.
		float onLeadIn = ( 1.0 - smoothstep( 0.6, 2.4, abs( ground.x ) ) ) * step( fromHangar.y, -4.0 ) * step( LEAD_IN_END, fromHangar.y );
		float onCentre = ( 1.0 - smoothstep( 0.8, 3.2, abs( fromHangar.y - TAXIWAY_Z ) ) ) * step( abs( ground.x ), TAXIWAY_REACH );
		worn -= 0.22 * onLeadIn * noise( vec2( ground.x * 4.0, ground.y * 0.2 ) );
		worn -= 0.22 * onCentre * noise( vec2( ground.x * 0.2, ground.y * 4.0 ) );
		// The concrete's edge, ragged where the grass creeps over it, with the dirt it gathers.
		float edge = apronOutside( fromHangar ) + 2.5 * ( noise( ground * 0.08 ) - 0.5 ) + 1.0 * ( noise( ground * 0.6 ) - 0.5 );
		worn -= 0.18 * smoothstep( -5.0, 0.0, edge );
		color *= 1.0 + clamp( worn, -0.35, 0.25 );
		if ( lineStrip.z > 0.0 ) {
			// The paint as X-Plane lays it: its own width, wear and black edging.
			float across = 0.5 * ( lineStrip.x + lineStrip.y ) + ground.x / lineStrip.z;
			vec4 paint = texture2D( linePaint, vec2( across, ground.y / lineStrip.w ) );
			float onStrip = step( lineStrip.x, across ) * step( across, lineStrip.y ) * step( ground.y, doorZ ) * step( doorZ + LEAD_IN_END, ground.y );
			color = mix( color, paint.rgb, paint.a * onStrip );
		} else {
			float line = stroke( abs( ground.x ), 0.075, pixel.x ) * step( ground.y, doorZ ) * step( doorZ + LEAD_IN_END, ground.y );
			color = mix( color, taxiLine, line );
		}
		// Lit by the sun, where the hangar does not shade it, and by the whole sky.
		vec3 light = ( onGround * clearOfHall( ground ) + ambient ) / 3.1415927;
		// Rain leaves the concrete darker, with sheets of water that mirror the sky at a low angle.
		float sheet = wet * ( 0.35 + 0.65 * smoothstep( 0.35, 0.65, noise( ground * 0.12 ) ) );
		float glance = pow( 1.0 - clamp( - direction.y, 0.0, 1.0 ), 5.0 );
		vec3 lit = color * mix( 1.0, 0.55, wet ) * light;
		// After dark the hangar's floodlights light the apron in front of it.
		if ( lampsOn > 0.0 ) {
			vec3 point = vec3( ground.x, 0.0, ground.y );
			vec3 flooded = floodsOn( point, vec3( 0.0, 1.0, 0.0 ) ) / lampsOn;
			// The taxiway lights: green down the lead-in line and the taxiway's centre line, blue
			// along the taxiway's edges, each lighting the concrete round it as a lamp that high
			// does (the lamps themselves are drawn as points, see apronLamps).
			vec2 fromDoor = ground - vec2( 0.0, doorZ );
			float offTaxiway = step( TAXIWAY_REACH, abs( ground.x ) ) * 1e3;
			// Each as (across the line, along it to the nearest light).
			vec2 onLine = vec2( ground.x, ( fract( fromDoor.y / LEAD_IN_SPACING ) - 0.5 ) * LEAD_IN_SPACING );
			float toLine = length( onLine ) + step( 0.0, fromDoor.y ) * 1e3 + step( fromDoor.y, LEAD_IN_END ) * 1e3;
			vec2 onCentre = vec2( fromDoor.y - TAXIWAY_Z, ( fract( ground.x / CENTRE_SPACING ) - 0.5 ) * CENTRE_SPACING );
			float toCentre = length( onCentre ) + offTaxiway;
			float edgeAlong = ( fract( ground.x / EDGE_SPACING ) - 0.5 ) * EDGE_SPACING;
			float toEdge = min(
				length( vec2( edgeAlong, fromDoor.y - TAXIWAY_Z - TAXIWAY_HALF ) ),
				length( vec2( edgeAlong, fromDoor.y - TAXIWAY_Z + TAXIWAY_HALF ) )
			) + offTaxiway;
			// A centre line light shines along the line from flush in the concrete, so it lights
			// a streak of it ahead and behind and nothing to the side; an edge light on its stalk
			// lights a pool round its foot.
			float low = LEAD_IN_HEIGHT;
			float level = sqrt( 1.0 - LEAD_IN_RISE * LEAD_IN_RISE );
			float along = ( level * abs( onLine.y ) - LEAD_IN_RISE * low ) * inversesqrt( toLine * toLine + low * low );
			flooded += leadInLight * smoothstep( LEAD_IN_CONE.x, LEAD_IN_CONE.y, along ) * low / pow( toLine * toLine + low * low, 1.5 );
			float alongCentre = ( level * abs( onCentre.y ) - LEAD_IN_RISE * low ) * inversesqrt( toCentre * toCentre + low * low );
			flooded += leadInLight * smoothstep( LEAD_IN_CONE.x, LEAD_IN_CONE.y, alongCentre ) * low / pow( toCentre * toCentre + low * low, 1.5 );
			float high = EDGE_HEIGHT;
			flooded += edgeLight * high / pow( toEdge * toEdge + high * high, 1.5 );
			lit += color * mix( 1.0, 0.55, wet ) * flooded * lampsOn / 3.1415927;
		}
		// The aircraft's own landing and taxi lights, out through the open door: the same beams
		// that light the hall, at the same candela.
		if ( beamsLit > 0.0 ) {
			vec3 point = vec3( ground.x, 0.0, ground.y );
			vec3 thrown = vec3( 0.0 );
			for ( int i = 0; i < MOST_BEAMS; i++ ) {
				thrown += lampOn( beamAt[ i ], beamAim[ i ], beamCone[ i ], beamLight[ i ], point ) * throughDoor( beamAt[ i ], point );
			}
			lit += color * mix( 1.0, 0.55, wet ) * thrown / 3.1415927;
		}
		color = mix( lit, horizon, sheet * ( 0.06 + 0.5 * glance ) );
		// Grass beyond the apron, then haze up to the trees.
		vec3 open = ( onGround + ambient ) / 3.1415927;
		// A sharp edge, softened only as much as a pixel covers out there so it never shimmers.
		float blur = 1.5 * max( pixel.x, pixel.y );
		color = mix( color, mix( grass, snowCover, step( 0.001, snow ) ) * open, smoothstep( -0.6 - blur, 0.8 + blur, edge ) );
		color = mix( color, trees * open, smoothstep( 150.0, 900.0, reach ) );
		// The air between takes its share of the light and gives the horizon's in its place.
		color = mix( horizon, color, exp( - extinction * max( reach, 0.0 ) ) );
	}
	// Rain and snow fall between the eye and everything out there: first as a veil that takes
	// the distance away, then as streaks or flakes, each column of the picture with its own.
	float falling = max( rain, snow );
	if ( falling > 0.0 ) {
		color = mix( color, horizon, 0.45 * falling * smoothstep( -0.3, 0.05, direction.y ) );
		veil = mix( veil, 1.0, 0.45 * falling * smoothstep( -0.3, 0.05, direction.y ) );
		color += ( ambient / 3.1415927 + cloud ) * fallingGlint();
	}
	gl_FragColor = vec4( color, veil );
}
`;

/** 1 while the clear sky is drawn behind this one (see `LibrarySky`), which then leaves its own out. */
export const skyDrawnElsewhere = { value: 0 };

/** What the air outside is doing: all of it only moves the picture, none of it lights it. */
export interface OutsideAir {
  /** How hard it rains, 0 to 1. */
  rain: number;
  /** How hard it snows, 0 to 1. */
  snow: number;
  /** Where the wind blows to over the ground, metres a second: x across the door, z into the hall. */
  wind: [number, number];
}

export const STILL_AIR: OutsideAir = { rain: 0, snow: 0, wind: [0, 0] };

/** One of the sky's tables as a texture the shader reads between the cells of. */
function tableTexture(): DataTexture {
  const texture = new DataTexture(
    new Uint16Array(SKY_VIEW.width * SKY_VIEW.height * 4),
    SKY_VIEW.width,
    SKY_VIEW.height,
    RGBAFormat,
    HalfFloatType
  );
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  return texture;
}

function fill(texture: DataTexture, cells: Float32Array): void {
  const data = texture.image.data as Uint16Array;
  for (let i = 0; i < cells.length; i++) data[i] = DataUtils.toHalfFloat(cells[i] ?? 0);
  texture.needsUpdate = true;
}

/**
 * What is seen through the open door: the sky with its sun and cloud, far treelines, and the
 * concrete apron with its lead-in line running out to the grass, the hangar's shadow across it,
 * at any hour (see `SkyLook`) and wet or dry. All of it is one shader on one shell around the
 * camera. The sky is read from two small tables filled when the hour changes, so a pixel of
 * sky costs two texture reads, and it is only paid for on the pixels the door leaves open.
 *
 * @param doorZ where the door stands: the lead-in line runs out from there, and the hall
 *   stretches back from it.
 * @param hall the hall's size: across the door, floor to ridge, front to back.
 * @param floods the floodlights on the hangar's front wall, which light the apron after dark
 */
export function buildOutdoors(
  doorZ: Meters,
  hall: { width: Meters; height: Meters; depth: Meters },
  floods: Floodlight[] = []
): {
  object: Mesh;
  /** The hour's look, and whether rain has wetted the apron. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  setAir: (air: OutsideAir) => void;
  /** Moves the cloud and the rain on to this many seconds after the hall was built. */
  setTime: (seconds: number) => void;
  /** The aircraft's beams that reach out of the hall; none puts them out. */
  setBeams: (beams: ApronBeam[]) => void;
  /** The doorway the beams pass, and how far the door stands open: 0 shut, 1 fully open. */
  setDoorway: (doorway: Doorway, open: number) => void;
  /** The floodlights of the masts out on the apron, besides the hangar's own; none takes them away. */
  setFloods: (masts: Floodlight[]) => void;
  /** X-Plane's moon map and apron concrete (see `ApronExtras`), once they are read; null for none. */
  setTextures: (
    moon: Texture | null,
    pavement: Pavement | null,
    line: { map: Texture; left: number; right: number; covers: [Meters, Meters] } | null
  ) => void;
  /** The rain and snow, for whatever else is drawn out there (see `FALLING_GLSL`). */
  falling: FallingUniforms;
  /** The floodlights, for whatever else they shine on (see `FLOODS_GLSL`). */
  floods: FloodUniforms;
  dispose: () => void;
} {
  const falling: FallingUniforms = {
    time: { value: 0 },
    rain: { value: 0 },
    snow: { value: 0 },
    slant: { value: 0 },
  };
  // Unused places are lamps of no light, so the shader's loop has a fixed length.
  const dark: Floodlight = {
    position: [0, -1e3, 0],
    direction: [0, -1, 0],
    color: [0, 0, 0],
    intensity: 0,
    beamCos: 1,
  };
  // The hangar's own floodlights first, then the apron's masts once its scenery has come.
  const filled = (masts: Floodlight[]) =>
    Array.from({ length: MOST_FLOODS }, (_, i) => [...floods, ...masts][i] ?? dark);
  const flooding = filled([]);
  const geometry = new SphereGeometry(1, 32, 16);
  const air = tableTexture();
  const haze = tableTexture();
  const material = new ShaderMaterial({
    uniforms: {
      airTable: { value: air },
      hazeTable: { value: haze },
      sunDirection: { value: new Vector3(0, 1, 0) },
      sun: { value: new Color(0, 0, 0) },
      ambient: { value: new Color(0, 0, 0) },
      cloud: { value: new Color(0, 0, 0) },
      night: { value: new Color(0, 0, 0) },
      cover: { value: 0 },
      extinction: { value: 0 },
      skyDrawnElsewhere,
      lowSky: { value: new Color(0, 0, 0) },
      lampsOn: { value: 0 },
      floodAt: { value: flooding.map((flood) => new Vector3(...flood.position)) },
      floodAim: { value: flooding.map((flood) => new Vector3(...flood.direction).normalize()) },
      floodCone: {
        value: flooding.map((flood) => {
          const { coneCos, penumbraCos } = spotCone(flood.beamCos);
          return new Vector2(coneCos, penumbraCos);
        }),
      },
      floodLight: {
        value: flooding.map(
          (flood) => new Vector3(...intensityColor(flood.color, flood.intensity))
        ),
      },
      beamAt: { value: Array.from({ length: MOST_APRON_BEAMS }, () => new Vector3()) },
      beamAim: { value: Array.from({ length: MOST_APRON_BEAMS }, () => new Vector3(0, -1, 0)) },
      beamCone: { value: Array.from({ length: MOST_APRON_BEAMS }, () => new Vector2(1, 1)) },
      beamLight: { value: Array.from({ length: MOST_APRON_BEAMS }, () => new Vector3()) },
      beamsLit: { value: 0 },
      doorway: { value: new Vector4(0, 0, 0, 0) },
      wet: { value: 0 },
      ...falling,
      drift: { value: new Vector2(0, 0) },
      leadInLight: {
        value: new Vector3(...intensityColor(LEAD_IN_LIGHT.toArray() as Rgb, LEAD_IN_INTENSITY)),
      },
      edgeLight: {
        value: new Vector3(...intensityColor(EDGE_LIGHT.toArray() as Rgb, EDGE_INTENSITY)),
      },
      moonMap: { value: null as Texture | null },
      moonDirection: { value: new Vector4(0, 1, 0, 0) },
      pavement: { value: null as Texture | null },
      pavementSize: { value: new Vector3(1, 1, 0) },
      pavementWear: { value: null as Texture | null },
      wearSize: { value: new Vector2(1, 0) },
      linePaint: { value: null as Texture | null },
      lineStrip: { value: new Vector4(0, 0, 0, 1) },
      apron: { value: APRON },
      trees: { value: TREES },
      grass: { value: GRASS },
      snowCover: { value: SNOW },
      taxiLine: { value: TAXI_LINE },
      doorZ: { value: doorZ },
      hall: { value: new Vector3(hall.width / 2, hall.height, hall.depth) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: BackSide,
    depthWrite: false,
    // Laid over the clear sky behind it by how much of it each pixel hides (see `veil`); the
    // colour already counts that share.
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  // After the hall, so the pixels the hall covers are never shaded, and before anything else
  // that is see-through, which stands in front of it.
  object.renderOrder = -999;
  const { uniforms } = material;
  let wind: [number, number] = [0, 0];
  let hasMoon = false;
  let moonKnown = false;
  return {
    object,
    falling,
    floods: {
      lampsOn: uniforms.lampsOn ?? { value: 0 },
      floodAt: uniforms.floodAt ?? { value: [] },
      floodAim: uniforms.floodAim ?? { value: [] },
      floodCone: uniforms.floodCone ?? { value: [] },
      floodLight: uniforms.floodLight ?? { value: [] },
      doorZ: uniforms.doorZ ?? { value: 0 },
      hall: uniforms.hall ?? { value: new Vector3() },
    },
    setFloods: (masts) => {
      filled(masts).forEach((flood, i) => {
        (uniforms.floodAt?.value as Vector3[])[i]?.set(...flood.position);
        (uniforms.floodAim?.value as Vector3[])[i]?.set(...flood.direction).normalize();
        const { coneCos, penumbraCos } = spotCone(flood.beamCos);
        (uniforms.floodCone?.value as Vector2[])[i]?.set(coneCos, penumbraCos);
        (uniforms.floodLight?.value as Vector3[])[i]?.set(
          ...intensityColor(flood.color, flood.intensity)
        );
      });
    },
    setTextures: (moon, pavement, line) => {
      if (uniforms.linePaint) uniforms.linePaint.value = line?.map ?? null;
      uniforms.lineStrip?.value.set(
        line?.left ?? 0,
        line?.right ?? 0,
        line?.covers[0] ?? 0,
        line?.covers[1] ?? 1
      );
      hasMoon = moon !== null;
      if (uniforms.moonMap) uniforms.moonMap.value = moon;
      if (uniforms.pavement) uniforms.pavement.value = pavement?.map ?? null;
      if (uniforms.apron) uniforms.apron.value = pavement?.albedo ?? APRON;
      uniforms.pavementSize?.value.set(
        pavement?.tile[0] ?? 1,
        pavement?.tile[1] ?? 1,
        pavement ? 1 : 0
      );
      if (uniforms.pavementWear) uniforms.pavementWear.value = pavement?.wear?.map ?? null;
      uniforms.wearSize?.value.set(pavement?.wear?.tile ?? 1, pavement?.wear ? 1 : 0);
      uniforms.moonDirection?.value.setW(hasMoon && moonKnown ? 1 : 0);
    },
    setAir: (air) => {
      wind = air.wind;
      falling.rain.value = air.rain;
      falling.snow.value = air.snow;
      // Rain leans with the wind across the picture, up to about 20 degrees.
      falling.slant.value = Math.max(-0.36, Math.min(0.36, air.wind[0] / 25));
    },
    setBeams: (beams) => {
      for (let i = 0; i < MOST_APRON_BEAMS; i++) {
        const beam = beams[i];
        (uniforms.beamAt?.value as Vector3[])[i]?.set(...(beam?.position ?? [0, 0, 0]));
        (uniforms.beamAim?.value as Vector3[])[i]
          ?.set(...(beam?.direction ?? [0, -1, 0]))
          .normalize();
        (uniforms.beamCone?.value as Vector2[])[i]?.set(beam?.coneCos ?? 1, beam?.penumbraCos ?? 1);
        (uniforms.beamLight?.value as Vector3[])[i]?.set(...(beam?.light ?? [0, 0, 0]));
      }
      if (uniforms.beamsLit) uniforms.beamsLit.value = Math.min(beams.length, MOST_APRON_BEAMS);
    },
    setDoorway: (doorway, open) => {
      uniforms.doorway?.value.set(doorway.left, doorway.right, doorway.height, open);
    },
    setTime: (seconds) => {
      falling.time.value = seconds;
      uniforms.drift?.value.set(wind[0] * seconds * CLOUD_DRIFT, wind[1] * seconds * CLOUD_DRIFT);
    },
    setSky: (sky, wet) => {
      fill(air, sky.air);
      fill(haze, sky.haze);
      uniforms.sunDirection?.value.set(...sky.sunDirection);
      uniforms.sun?.value.copy(sky.sun);
      uniforms.ambient?.value.copy(sky.ambient);
      uniforms.cloud?.value.copy(sky.cloud);
      uniforms.lowSky?.value.copy(sky.lowSky);
      uniforms.night?.value.copy(sky.night);
      const moon = sky.moonDirection;
      moonKnown = moon !== null;
      uniforms.moonDirection?.value.set(...(moon ?? [0, 1, 0]), moon && hasMoon ? 1 : 0);
      if (uniforms.cover) uniforms.cover.value = sky.cover;
      if (uniforms.extinction) uniforms.extinction.value = sky.extinction;
      if (uniforms.lampsOn) uniforms.lampsOn.value = outdoorLampsOn(sky.dark);
      nightLit.value = outdoorLampsOn(sky.dark);
      if (uniforms.wet) uniforms.wet.value = wet ? 1 : 0;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      air.dispose();
      haze.dispose();
    },
  };
}
