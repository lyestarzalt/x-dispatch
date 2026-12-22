import {
  CubeCamera,
  HalfFloatType,
  type Line,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Mesh,
  type Object3D,
  type Points,
  type Scene,
  ShaderChunk,
  ShaderMaterial,
  type Texture,
  Vector3,
  WebGLCubeRenderTarget,
  type WebGLProgramParametersWithUniforms,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Meters } from '@/types/units';

/** Probes stand about this far apart. */
const PROBE_SPACING: Meters = 9;
/** And this far off the walls, the floor and the roof: a probe in a wall sees nothing. */
const OFF_THE_WALLS: Meters = 1.5;
/** A hall has at least this many probes a side, and no more than `MOST_A_SIDE`. */
const FEWEST_A_SIDE = 2;
const MOST_A_SIDE = 6;
/** Side of each face of a probe's view of the hall, in pixels. */
const VIEW_PX = 32;
/** The view is summed from a copy this many pixels a side: 96 directions round the probe. */
const SUMMED_PX = 4;
/** The six directions a probe keeps its light for: +x, -x, +y, -y, +z, -z. */
const FACES = 6;
/**
 * Light is followed this many times round the hall after a change: once for what the lamps and
 * the door light directly, and again for what that lights in turn.
 */
const ROUNDS = 3;

/** How many probes stand along a side of this length, at most `most`. */
export function probesAlong(length: Meters, most = MOST_A_SIDE): number {
  const between = length - 2 * OFF_THE_WALLS;
  if (!(between > 0)) return FEWEST_A_SIDE;
  return Math.min(most, Math.max(FEWEST_A_SIDE, Math.round(between / PROBE_SPACING) + 1));
}

/**
 * The box the probes stand in: the hall, centred on the origin with its floor at y = 0, or the
 * hall and the ramp in front of its door together, with its middle moved along z.
 */
export interface LightBox {
  width: Meters;
  height: Meters;
  depth: Meters;
  /** Where the box's middle stands along z; 0 when left out. */
  middleZ?: Meters;
}

export interface ProbeGrid {
  /** Probes along x, y and z. */
  count: [number, number, number];
  /** The first probe's place, and the step from one to the next. */
  first: [Meters, Meters, Meters];
  step: [Meters, Meters, Meters];
}

/** The probes of a box, at most `mostAlongZ` along its length. */
export function probeGrid(hall: LightBox, mostAlongZ = MOST_A_SIDE): ProbeGrid {
  const along = (length: Meters, from: Meters, most = MOST_A_SIDE): [number, Meters, Meters] => {
    const count = probesAlong(length, most);
    const between = Math.max(0, length - 2 * OFF_THE_WALLS);
    return [count, from + Math.min(OFF_THE_WALLS, length / 2), between / (count - 1)];
  };
  const x = along(hall.width, -hall.width / 2);
  const y = along(hall.height, 0);
  const z = along(hall.depth, (hall.middleZ ?? 0) - hall.depth / 2, mostAlongZ);
  return {
    count: [x[0], y[0], z[0]],
    first: [x[1], y[1], z[1]],
    step: [x[2], y[2], z[2]],
  };
}

/**
 * Where a probe's light towards one of its six directions is kept in the picture that holds
 * them all: one tile per direction across, one per level of z down, a probe's x and y inside it.
 */
export function probeTexel(
  count: [number, number, number],
  probe: [number, number, number],
  face: number
): [number, number] {
  return [face * count[0] + probe[0], probe[2] * count[1] + probe[1]];
}

/**
 * The hall's light, shared by every material that stands in it. Unset, a material is lit by the
 * scene's reflection map as three.js does it.
 */
const light = {
  hallLight: { value: null as Texture | null },
  hallLightOn: { value: 0 },
  hallLightFirst: { value: new Vector3() },
  hallLightStep: { value: new Vector3(1, 1, 1) },
  hallLightCount: { value: new Vector3(1, 1, 1) },
};

const FROM_REFLECTION_MAP = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
const FROM_PROBES = /* glsl */ `
			if ( hallLightOn > 0.5 ) {
				iblIrradiance += hallIrradiance( vHallPosition, inverseTransformDirection( geometryNormal, viewMatrix ) );
			} else {
				${FROM_REFLECTION_MAP}
			}`;
const PROBES_GLSL = /* glsl */ `
uniform sampler2D hallLight;
uniform float hallLightOn;
uniform vec3 hallLightFirst;
uniform vec3 hallLightStep;
uniform vec3 hallLightCount;
varying vec3 vHallPosition;
// The light arriving from one of the six directions, at a place given in probes from the first.
vec3 hallLightFrom( float face, vec3 at ) {
	vec2 size = vec2( 6.0 * hallLightCount.x, hallLightCount.y * hallLightCount.z );
	float below = floor( at.z );
	float above = min( below + 1.0, hallLightCount.z - 1.0 );
	float u = ( face * hallLightCount.x + at.x + 0.5 ) / size.x;
	vec3 a = texture2D( hallLight, vec2( u, ( below * hallLightCount.y + at.y + 0.5 ) / size.y ) ).rgb;
	vec3 b = texture2D( hallLight, vec2( u, ( above * hallLightCount.y + at.y + 0.5 ) / size.y ) ).rgb;
	return mix( a, b, at.z - below );
}
// The light falling on a surface here that faces this way, between the probes round it. A
// probe keeps the light on six faces of a cube, and a surface takes of each of the three it
// faces by the square of how far it faces it.
vec3 hallIrradiance( vec3 position, vec3 normal ) {
	vec3 at = clamp( ( position - hallLightFirst ) / hallLightStep, vec3( 0.0 ), hallLightCount - 1.0 );
	vec3 share = normal * normal;
	vec3 back = step( normal, vec3( 0.0 ) );
	return share.x * hallLightFrom( back.x, at )
		+ share.y * hallLightFrom( 2.0 + back.y, at )
		+ share.z * hallLightFrom( 4.0 + back.z, at );
}
`;

/**
 * Shader patch: a material's ambient light comes from the hall's probes, where the hall has
 * them (see `createHallLight`).
 */
export function lightFromHall(shader: WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, light);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHallPosition;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvHallPosition = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;'
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${PROBES_GLSL}`)
    .replace(
      '#include <lights_fragment_maps>',
      ShaderChunk.lights_fragment_maps.replace(FROM_REFLECTION_MAP, FROM_PROBES)
    );
}

const WHOLE_TEXEL = /* glsl */ `
void main() {
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;
/**
 * The light falling on a face of a cube at the probe: everything the probe sees, each direction
 * weighed by the cosine of its angle to the face (Lambert) and by the solid angle its pixel
 * covers on the view's cube.
 */
const LIGHT_ON_A_FACE = /* glsl */ `
uniform samplerCube seen;
uniform vec3 facing;
uniform float level;
const float SIDE = ${SUMMED_PX}.0;
vec3 towards( int face, vec2 at ) {
	if ( face == 0 ) return vec3( 1.0, - at.y, - at.x );
	if ( face == 1 ) return vec3( - 1.0, - at.y, at.x );
	if ( face == 2 ) return vec3( at.x, 1.0, at.y );
	if ( face == 3 ) return vec3( at.x, - 1.0, - at.y );
	if ( face == 4 ) return vec3( at.x, - at.y, 1.0 );
	return vec3( - at.x, - at.y, - 1.0 );
}
void main() {
	vec3 sum = vec3( 0.0 );
	for ( int face = 0; face < 6; face ++ ) {
		for ( float row = 0.0; row < SIDE; row ++ ) {
			for ( float column = 0.0; column < SIDE; column ++ ) {
				vec2 at = ( vec2( column, row ) + 0.5 ) / SIDE * 2.0 - 1.0;
				vec3 ray = towards( face, at );
				float far = dot( ray, ray );
				float solidAngle = 4.0 / ( SIDE * SIDE ) / ( far * sqrt( far ) );
				float cosine = max( 0.0, dot( normalize( ray ), facing ) );
				sum += textureLod( seen, ray, level ).rgb * cosine * solidAngle;
			}
		}
	}
	gl_FragColor = vec4( sum, 1.0 );
}
`;
const FACINGS = [
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, -1, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 0, -1),
];

/**
 * Takes what can be seen of these objects out of the picture, and gives back the way to put it
 * back. Their lights stay lit: three.js leaves out the lights of anything hidden whole, and an
 * aircraft hidden that way would take its landing lights' beams out of the hall with it.
 */
export function hideSurfaces(objects: (Object3D | null)[]): () => void {
  const hidden: Object3D[] = [];
  for (const object of objects) {
    object?.traverseVisible((part) => {
      if ((part as Mesh).isMesh || (part as Points).isPoints || (part as Line).isLine) {
        hidden.push(part);
      }
    });
  }
  for (const part of hidden) part.visible = false;
  return () => {
    for (const part of hidden) part.visible = true;
  };
}

/**
 * Takes every surface out of the picture but those of `kept`, and gives back the way to put
 * them back. Lights stay lit, as with `hideSurfaces`.
 */
export function hideSurfacesExcept(scene: Object3D, kept: Object3D): () => void {
  const hidden: Object3D[] = [];
  const visit = (part: Object3D) => {
    if (part === kept || !part.visible) return;
    if ((part as Mesh).isMesh || (part as Points).isPoints || (part as Line).isLine) {
      hidden.push(part);
    }
    part.children.forEach(visit);
  };
  visit(scene);
  for (const part of hidden) part.visible = false;
  return () => {
    for (const part of hidden) part.visible = true;
  };
}

export interface HallLight {
  /** How many probes the hall has. */
  probes: number;
  /** The light changed: every probe looks again, `ROUNDS` times over. */
  refresh: () => void;
  /** Probes still to look. */
  pending: () => number;
  /**
   * Has the next `howMany` probes look at the hall and keeps what they see. Whatever is in
   * `unseen` is left out of their view, though its lights still shine (see `hideSurfaces`).
   */
  look: (gl: WebGLRenderer, scene: Scene, howMany: number, unseen: (Object3D | null)[]) => void;
  dispose: () => void;
}

/**
 * The light in a hall, measured where it is: probes stand through the hall, and each keeps the
 * light that reaches it from all round, summed onto the six faces of a cube. A surface is lit
 * by the probes nearest it, so the daylight from an open door is strong by the door and fades
 * down the hall, a wall takes the colour of the floor it stands on, and the lamps' light comes
 * back off whatever they light. Each look at the hall is lit by the looks before it, which is
 * how light that has bounced more than once gets in.
 */
export function createHallLight(hall: LightBox, mostAlongZ = MOST_A_SIDE): HallLight {
  const grid = probeGrid(hall, mostAlongZ);
  const [nx, ny, nz] = grid.count;
  const probes = nx * ny * nz;
  const kept = new WebGLRenderTarget(FACES * nx, ny * nz, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  kept.scissorTest = true;
  const view = new WebGLCubeRenderTarget(VIEW_PX, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const camera = new CubeCamera(0.2, 2000, view);
  const summing = new ShaderMaterial({
    uniforms: {
      seen: { value: view.texture },
      facing: { value: new Vector3() },
      level: { value: Math.log2(VIEW_PX / SUMMED_PX) },
    },
    vertexShader: WHOLE_TEXEL,
    fragmentShader: LIGHT_ON_A_FACE,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(summing);

  // The materials read these probes from the moment they first look, and dark until they have:
  // their first look is then lit by the lamps and the door alone, and holds none of the
  // reflection map's light. Set on every look and not once here: a hall may be made twice over
  // (React does so while developing), and the materials must read the one that is looking.
  const shine = () => {
    light.hallLight.value = kept.texture;
    light.hallLightFirst.value.set(...grid.first);
    // A side with one step of nothing still divides.
    light.hallLightStep.value.set(...grid.step).max(new Vector3(1e-3, 1e-3, 1e-3));
    light.hallLightCount.value.set(nx, ny, nz);
    light.hallLightOn.value = 1;
  };

  let next = 0;
  let toLook = 0;

  return {
    probes,
    refresh() {
      toLook = ROUNDS * probes;
    },
    pending: () => toLook,
    look(gl, scene, howMany, unseen) {
      shine();
      const showAgain = hideSurfaces(unseen);
      const drawnTo = gl.getRenderTarget();
      const cleared = gl.autoClear;
      // No shadow map is drawn again for a probe's view: drawn now, it would be drawn without
      // whatever is left out of the view, and the aircraft's shadow would come and go.
      const shadowsFollowed = gl.shadowMap.autoUpdate;
      gl.shadowMap.autoUpdate = false;
      for (let i = 0; i < howMany && toLook > 0; i++) {
        const probe: [number, number, number] = [
          next % nx,
          Math.floor(next / nx) % ny,
          Math.floor(next / (nx * ny)),
        ];
        camera.position.set(
          grid.first[0] + probe[0] * grid.step[0],
          grid.first[1] + probe[1] * grid.step[1],
          grid.first[2] + probe[2] * grid.step[2]
        );
        gl.autoClear = true;
        camera.update(gl, scene);
        gl.autoClear = false;
        FACINGS.forEach((facing, face) => {
          const [x, y] = probeTexel(grid.count, probe, face);
          kept.viewport.set(x, y, 1, 1);
          kept.scissor.set(x, y, 1, 1);
          // The target's own viewport is taken up when it is set.
          gl.setRenderTarget(kept);
          summing.uniforms.facing?.value.copy(facing);
          quad.render(gl);
        });
        next = (next + 1) % probes;
        toLook -= 1;
      }
      gl.autoClear = cleared;
      gl.shadowMap.autoUpdate = shadowsFollowed;
      gl.setRenderTarget(drawnTo);
      showAgain();
    },
    dispose() {
      if (light.hallLight.value === kept.texture) {
        light.hallLightOn.value = 0;
        light.hallLight.value = null;
      }
      kept.dispose();
      view.dispose();
      summing.dispose();
      quad.dispose();
    },
  };
}
