import { Vector2, type WebGLRenderer } from 'three';
import type { Candela, Lux, Meters, Nits, Radians } from '@/types/units';

/**
 * The one scale every light in the preview is drawn on: a surface of 1 cd/m² is this much in the
 * picture before the camera's exposure. three.js takes a spotlight in candela, a directional
 * light in lux and a rectangular light in cd/m², so each is given its real figure times this.
 * Small enough that sunlit white paint (about 25 000 cd/m²) fits the half floats the picture is
 * kept in, large enough that a floodlit apron at night does not sink below their precision.
 */
export const SCENE_PER_NIT = 1e-3;

/**
 * The sun's light above the air, on a surface facing it: the unit the atmosphere model works in
 * (see `atmosphere.ts`). The figure the IES lighting handbook gives.
 */
export const SOLAR_ILLUMINANCE: Lux = 127_500;

/**
 * The brightest the picture can hold: the largest half float. Only the sun's disc goes past it,
 * which is far beyond white at any exposure.
 */
export const BRIGHTEST_STORED = 65_000;

/**
 * How far the night is on, 0 by day to 1 after dark, for every surface whose night texture
 * (X-Plane's `TEXTURE_LIT`) follows the hour. One value shared by all of them; the outdoors
 * sets it with the hour (see `outdoorLampsOn`).
 */
export const nightLit = { value: 0 };

export function nitsInScene(luminance: Nits): number {
  return luminance * SCENE_PER_NIT;
}

export function candelaInScene(intensity: Candela): number {
  return intensity * SCENE_PER_NIT;
}

export function luxInScene(illuminance: Lux): number {
  return illuminance * SCENE_PER_NIT;
}

/**
 * A lamp seen from afar is a point: drawn as a disc of its real size, or a pixel across once it
 * is smaller than that, at the luminance that gives the eye the lamp's own candela. Nothing is
 * added round it; the glare a bright lamp makes is the camera lens's (see the view's bloom).
 *
 * GLSL. `lampDisc` takes the lamp's radius in metres, the eye-space depth and the projection's
 * vertical scale, and gives the radius to draw in metres; `lampLuminance` the luminance in scene
 * units for an intensity already in scene units. Needs `uniform float bufferHeight`, the height
 * in pixels of what is drawn into.
 */
const drawnSize = new Vector2();
/**
 * The height in pixels of the picture being drawn, for `bufferHeight`: the part of a render
 * target in use (a meter draws several views into one target, each in its own band), or the
 * canvas's buffer.
 */
export function drawnHeightPx(renderer: WebGLRenderer): number {
  const target = renderer.getRenderTarget();
  return target ? target.viewport.w : renderer.getDrawingBufferSize(drawnSize).y;
}

export const POINT_LAMP_GLSL = /* glsl */ `
float metresPerPixel( float depth, float verticalScale ) {
	// A view drawn upside down (three.js draws the faces of a cube map so) has a negative scale.
	return 2.0 * depth / ( abs( verticalScale ) * bufferHeight );
}
float lampDisc( float radius, float depth, float verticalScale ) {
	return max( radius, metresPerPixel( depth, verticalScale ) );
}
float lampLuminance( float intensity, float drawnRadius ) {
	return min( intensity / ( 3.1415927 * drawnRadius * drawnRadius ), ${BRIGHTEST_STORED.toFixed(1)} );
}
`;

/** The radius a lamp is drawn at, as `POINT_LAMP_GLSL` works it out: for tests. */
export function lampDisc(radius: Meters, metresPerPixel: Meters): Meters {
  return Math.max(radius, metresPerPixel);
}

/** The luminance, in scene units, that gives a disc of this radius the lamp's own candela. */
export function lampLuminance(intensity: Candela, drawnRadius: Meters): number {
  return Math.min(
    candelaInScene(intensity) / (Math.PI * drawnRadius * drawnRadius),
    BRIGHTEST_STORED
  );
}

/** A spotlight wider than this is not a spotlight any more (three.js stops at a right angle). */
export const WIDEST_BEAM: Radians = Math.PI * 0.42;
/** How much of a lamp's beam fades out towards its edge, as three.js's spotlight penumbra. */
export const BEAM_EDGE_SOFTNESS = 0.7;

/**
 * The cone of a lamp whose light table gives the cosine of its beam's half angle, as three.js's
 * spotlight draws it: full inside `penumbraCos`, fading to nothing at `coneCos`.
 */
export function spotCone(beamCos: number): {
  angle: Radians;
  coneCos: number;
  penumbraCos: number;
} {
  const angle = Math.min(Math.acos(Math.min(1, Math.max(0, beamCos))), WIDEST_BEAM);
  return {
    angle,
    coneCos: Math.cos(angle),
    penumbraCos: Math.cos(angle * (1 - BEAM_EDGE_SOFTNESS)),
  };
}

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * A lamp's colour carrying its candela, in scene units: the colour scaled so that the eye reads
 * the lamp's full intensity in it.
 */
export function intensityColor(
  color: readonly [number, number, number],
  intensity: Candela
): [number, number, number] {
  const seen = color[0] * LUMA[0] + color[1] * LUMA[1] + color[2] * LUMA[2];
  const scale = seen > 0 ? candelaInScene(intensity) / seen : 0;
  return [color[0] * scale, color[1] * scale, color[2] * scale];
}

/**
 * Kept in a lamp's `userData` when the lamp is a flat lit face and not a beam: the face's radius
 * in metres. A path tracer follows such a lamp as the face it is (see `solidCopy`).
 */
export const LIT_FACE = 'litFaceRadius';

/**
 * Set in the `userData` of a sheet that only keeps light out (the dark box round a hall): it is
 * no part of what lies outside, and a path tracer takes it for a black wall.
 */
export const LIGHT_TIGHT = 'lightTight';
