import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three';

const LIGHTS = '#include <lights_fragment_begin>';
/** The line of three's lighting that darkens a spot light by its shadow map. */
const LAMP_SHADOW = /^.*getShadow\( spotShadowMap.*$/m;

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
