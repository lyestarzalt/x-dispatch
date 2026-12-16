import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three';

const LIGHTS = '#include <lights_fragment_begin>';
/** The line of three's lighting that darkens a spot light by its shadow map. */
const LAMP_SHADOW = /^.*getShadow\( spotShadowMap.*$/m;

/** Every line of three's lighting that darkens a light by its shadow map. */
const ANY_SHADOW = /^.*ShadowMap\[.*$/gm;

/** Three's lighting with the spot lights' shadows left out, and every other shadow kept. */
export const LIGHTS_WITHOUT_LAMP_SHADOWS = ShaderChunk.lights_fragment_begin.replace(
  LAMP_SHADOW,
  ''
);

/**
 * Makes a surface that receives shadows take the sun's and not the lamps'. The hangar floor
 * already carries the lamps' shadow of the aircraft as a picture (see `FloorShadow`), so their
 * shadow maps would darken it twice; left unread, they also take none of the 16 textures a
 * material may hold.
 */
export function sunShadowOnly(shader: WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(LIGHTS, LIGHTS_WITHOUT_LAMP_SHADOWS);
}

/** Three's lighting with no shadow read at all. */
export const LIGHTS_WITHOUT_SHADOWS = ShaderChunk.lights_fragment_begin.replace(ANY_SHADOW, '');

/**
 * Makes a surface read no shadow map, for while it takes none. Three reads every shadow map in
 * the scene and only weighs them by `receiveShadow`, so each one still holds one of the 16
 * textures a material may hold; the floor-shadow bake adds eight.
 */
export function noShadows(shader: WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(LIGHTS, LIGHTS_WITHOUT_SHADOWS);
}
