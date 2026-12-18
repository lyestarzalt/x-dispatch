import { ShaderChunk, type WebGLProgramParametersWithUniforms } from 'three';

const SPOT_VARYING = 'varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];';
const SPOT_COORD = 'vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;';

/** Three's vertex declarations without the spot coordinates handed on. */
export const SHADOWMAP_PARS_VERTEX_PER_PIXEL = ShaderChunk.shadowmap_pars_vertex.replace(
  SPOT_VARYING,
  ''
);
/** Three's vertex shadow step without the spot coordinates (what is left unused is compiled out). */
export const SHADOWMAP_VERTEX_PER_PIXEL = ShaderChunk.shadowmap_vertex.replace(SPOT_COORD, '');
/** Three's fragment declarations, the spot coordinates held per pixel instead of handed on. */
export const SHADOWMAP_PARS_FRAGMENT_PER_PIXEL = ShaderChunk.shadowmap_pars_fragment.replace(
  SPOT_VARYING,
  `uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];\n\tvec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];`
);

/**
 * Where the pixel is in the world, from where it is before the camera, then three's own step
 * per spot light: the point moved off the surface by the light's normal bias, into its map.
 */
const SPOT_COORDS = /* glsl */ `
#if NUM_SPOT_LIGHT_COORDS > 0
	{
		vec3 spotWorldPosition = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
		#ifdef FLAT_SHADED
			vec3 spotWorldNormal = normalize( ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).xyz );
		#else
			vec3 spotWorldNormal = normalize( ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz );
		#endif
		vec4 spotShadowWorldPosition;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
			spotShadowWorldPosition = vec4( spotWorldPosition, 1.0 );
			#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
				spotShadowWorldPosition.xyz += spotWorldNormal * spotLightShadows[ i ].shadowNormalBias;
			#endif
			vSpotLightCoord[ i ] = spotLightMatrix[ i ] * spotShadowWorldPosition;
		}
		#pragma unroll_loop_end
	}
#endif
`;

/**
 * Works out the spot lights' shadow coordinates for each pixel instead of each vertex, as three
 * already does for its sun's cascades. A vertex otherwise hands on a coordinate for every lamp:
 * a tile-based graphics card (every Mac) writes all of them out before it shades a pixel, for
 * every triangle of the aircraft and the hall, in the view and again in the floor mirror. Six
 * lamp shadows made that a third of a High detail frame; per pixel it is a few multiplications,
 * and only where a pixel is drawn. The picture is the same.
 */
export function spotCoordsPerPixel(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <shadowmap_pars_vertex>', SHADOWMAP_PARS_VERTEX_PER_PIXEL)
    .replace('#include <shadowmap_vertex>', SHADOWMAP_VERTEX_PER_PIXEL);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <shadowmap_pars_fragment>', SHADOWMAP_PARS_FRAGMENT_PER_PIXEL)
    .replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>\n${SPOT_COORDS}`
    );
}
