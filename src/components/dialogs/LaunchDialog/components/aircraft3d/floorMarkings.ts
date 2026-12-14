import { Color, Vector2, type WebGLProgramParametersWithUniforms } from 'three';
import type { Meters } from '@/types/units';

/** Side of one poured slab: the floor is sawn into squares so it cracks along the cuts. */
const SLAB: Meters = 6;
/** Width of the painted lines, and how far in from the walls the walkway line runs. */
const LINE: Meters = 0.12;
const WALKWAY_INSET: Meters = 3;
/** The hatched strip that keeps the door's track clear: how deep, and how far in from the door. */
const THRESHOLD = { from: 0.4, to: 1.3, stripe: 0.7 };
const SAFETY_YELLOW = '#d9a514';
const HATCH_BLACK = '#17181a';

const f = (value: number) => value.toFixed(3);

/**
 * What a working hangar floor carries, painted into the concrete's own shading: sawn joints
 * between slabs that differ a little in tone, a yellow lead-in line from the door, a walkway
 * line along the walls, a hatched strip at the door, tyre rubber down the lead-in line and oil
 * stains. The paint is worn through in patches. Worked out per pixel from the place on the
 * floor, so it stays sharp from standing height.
 *
 * @returns the floor material's `onBeforeCompile`; the floor is a plane lying with its local y
 *   towards the back of the hall (the door at negative z)
 */
export function floorMarkings(width: Meters, depth: Meters) {
  const half = new Vector2(width / 2, depth / 2);
  const yellow = new Color(SAFETY_YELLOW);
  const black = new Color(HATCH_BLACK);
  return (shader: WebGLProgramParametersWithUniforms): void => {
    shader.uniforms.floorHalf = { value: half };
    shader.uniforms.floorYellow = { value: yellow };
    shader.uniforms.floorBlack = { value: black };
    shader.vertexShader = `varying vec2 vFloorAt;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvFloorAt = vec2( position.x, - position.y );'
    );
    shader.fragmentShader = /* glsl */ `
      uniform vec2 floorHalf;
      uniform vec3 floorYellow;
      uniform vec3 floorBlack;
      varying vec2 vFloorAt;
      float floorPaint = 0.0;
      float floorHash( vec2 p ) {
        return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      }
      float floorNoise( vec2 p ) {
        vec2 cell = floor( p );
        vec2 t = fract( p );
        t = t * t * ( 3.0 - 2.0 * t );
        return mix(
          mix( floorHash( cell ), floorHash( cell + vec2( 1.0, 0.0 ) ), t.x ),
          mix( floorHash( cell + vec2( 0.0, 1.0 ) ), floorHash( cell + vec2( 1.0, 1.0 ) ), t.x ),
          t.y
        );
      }
      // 1 within "halfWidth" of a line, falling off over one pixel.
      float floorLine( float distance, float halfWidth ) {
        float soft = fwidth( distance );
        return 1.0 - smoothstep( halfWidth - soft, halfWidth + soft, distance );
      }
      ${shader.fragmentShader}`
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        {
          vec2 at = vFloorAt;
          float fine = floorNoise( at * 9.0 );
          float broad = floorNoise( at * 1.3 );

          // Slabs: each a shade of its own, a dark sawn joint between them.
          vec2 slab = at / ${f(SLAB)};
          vec2 toJoint = ( 0.5 - abs( fract( slab ) - 0.5 ) ) * ${f(SLAB)};
          float joint = floorLine( min( toJoint.x, toJoint.y ), 0.008 );
          diffuseColor.rgb *= 1.0 + ( floorHash( floor( slab ) ) - 0.5 ) * 0.08;
          diffuseColor.rgb *= 1.0 - 0.6 * joint;

          // Oil and hydraulic fluid, most of it where aircraft stand and are worked on.
          float worked = exp( - dot( at, at ) / ( 0.18 * dot( floorHalf, floorHalf ) ) );
          float stain = smoothstep( 0.6, 0.78, floorNoise( at * 0.45 + 17.0 ) ) * ( 0.45 + 0.55 * fine );
          diffuseColor.rgb *= 1.0 - 0.3 * stain * ( 0.35 + 0.65 * worked );

          // Rubber where nose wheels are towed in along the line.
          float rubber = exp( - pow( at.x / 0.45, 2.0 ) ) * floorNoise( vec2( at.x * 7.0, at.y * 0.2 ) );
          diffuseColor.rgb *= 1.0 - 0.3 * rubber;

          // Paint: the lead-in line, the walkway along three walls, the hatched door strip.
          float inside = step( abs( at.x ), floorHalf.x - ${f(WALKWAY_INSET)} );
          float leadIn = floorLine( abs( at.x ), ${f(LINE / 2)} ) * step( at.y, floorHalf.y - ${f(WALKWAY_INSET)} );
          float walls = max( abs( at.x ) - floorHalf.x, at.y - floorHalf.y ) + ${f(WALKWAY_INSET)};
          float walkway = floorLine( abs( walls ), ${f(LINE / 2)} );
          float fromDoor = at.y + floorHalf.y;
          float strip = inside * step( ${f(THRESHOLD.from)}, fromDoor ) * step( fromDoor, ${f(THRESHOLD.to)} );
          float hatch = step( 0.5, fract( ( at.x + at.y ) / ${f(THRESHOLD.stripe)} ) );
          float yellow = max( max( leadIn, walkway ), strip * hatch );
          float painted = max( yellow, strip );
          // Worn through where feet and wheels pass, and in patches everywhere.
          float kept = smoothstep( 0.3, 0.62, 0.55 * fine + 0.6 * broad ) * ( 1.0 - 0.6 * rubber );
          floorPaint = painted * ( 0.25 + 0.75 * kept );
          vec3 paint = mix( floorBlack, floorYellow, yellow ) * ( 0.82 + 0.18 * fine );
          diffuseColor.rgb = mix( diffuseColor.rgb, paint, floorPaint );
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        // Floor paint is glossier than the concrete under it.
        roughnessFactor = mix( roughnessFactor, 0.4, floorPaint * 0.7 );`
      );
  };
}
