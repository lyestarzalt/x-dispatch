import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  FrontSide,
  Group,
  Matrix3,
  Mesh,
  MinEquation,
  OneFactor,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { ddsMeanColor } from '@/lib/aircraftModel/dds';
import type { AircraftModel, AircraftModelTexture } from '@/types/aircraftModel';
import type { Meters, Seconds } from '@/types/units';
import { buildSeenLamps } from './apronLamps';
import { decodeTexture } from './buildAircraft';
import {
  APRON,
  APRON_OUTSIDE_GLSL,
  FALLING_GLSL,
  FLOODS_GLSL,
  type FallingUniforms,
  type FloodUniforms,
  type Floodlight,
  GRASS,
  PAVED_GLSL,
  type Pavement,
} from './outdoors';
import { nitsInScene } from './photometry';
import type { SkyLook } from './skyLook';

/** Below this the sun's shadows run off to the horizon and are left out. */
const LOWEST_SHADOW_SUN = 0.05;
/** Shadows lie this far above the ground, so the two never fight over a pixel. */
const SHADOW_LIFT: Meters = 0.03;
/** A wet apron is darker (see `outdoors`). */
const WET_DARKENS = 0.55;
/** How far above the floor a face still counts as the ground slab under the hall. */
const FLOOR_SLAB_REACH: Meters = 0.1;

/**
 * Whatever stands where the aircraft is parked out on the ramp is set aside, whole, to the
 * nearer side of it: each corner carries its object's middle and reach (see `anchors`).
 */
const KEPT_CLEAR_GLSL = /* glsl */ `
attribute vec3 anchor;
// The ground kept clear: least and most x, then least and most z, in the scenery's own frame.
uniform vec4 keepClear;
vec3 keptClear( vec3 at ) {
	float reach = anchor.z;
	if ( anchor.x + reach > keepClear.x && anchor.x - reach < keepClear.y && anchor.y + reach > keepClear.z && anchor.y - reach < keepClear.w ) {
		float to = anchor.x >= 0.5 * ( keepClear.x + keepClear.y ) ? keepClear.y + reach : keepClear.x - reach;
		at.x += to - anchor.x;
	}
	return at;
}
`;
/** Corners of no object (the woods) never move: their anchor is far off. */
const NOWHERE = 1e6;

const LIT_VERTEX = /* glsl */ `
uniform mat3 uvTransform;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
${KEPT_CLEAR_GLSL}
void main() {
	vUv = ( uvTransform * vec3( uv, 1.0 ) ).xy;
	vNormal = mat3( modelMatrix ) * normal;
	vec4 world = modelMatrix * vec4( keptClear( position ), 1.0 );
	vWorld = world.xyz;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
/**
 * Lit by the same sun, sky and floodlights as the apron under it (see `outdoors`). The hall's
 * lamps do not reach out here, so none of the scene's lights is paid for.
 */
const LIT_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 sunDirection;
uniform vec3 sun;
uniform vec3 ambient;
uniform vec3 lowSky;
uniform float extinction;
uniform vec3 apronAlbedo;
uniform float upright;
uniform float roundHall;
uniform sampler2D litMap;
uniform float litLuminance;
uniform float litLevel;
uniform float litTurned;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
${FALLING_GLSL}
${FLOODS_GLSL}
void main() {
	vec4 paint = texture2D( map, vUv );
	// Nothing under the ground is drawn (see LOWEST_DRAWN in buildHangar).
	if ( paint.a < 0.5 || vWorld.y < 0.0 ) discard;
	// The hangar's outside brings a ground slab of its own, level with the hall's floor, and
	// two faces at one height fight over every pixel. Inside the hall the floor is the hall's.
	if ( roundHall > 0.5 && vWorld.y < ${FLOOR_SLAB_REACH.toFixed(2)} && abs( vWorld.x ) < hall.x && vWorld.z > doorZ && vWorld.z < doorZ + hall.z ) discard;
	vec3 normal = normalize( vNormal );
	if ( ! gl_FrontFacing && upright < 0.5 ) normal = - normal;
	float facing = max( dot( normal, sunDirection ), 0.0 ) * step( 0.0, sunDirection.y );
	// A face sees as much of the sky above as it faces up, and of the ground below as it faces
	// down; the ground sends back what the concrete reflects of the sun and sky on it.
	// After dark that is the floodlights' light on the ground at the face's foot.
	vec3 fromGround = apronAlbedo * ( sun * max( sunDirection.y, 0.0 ) + ambient + floodsOn( vec3( vWorld.x, 0.0, vWorld.z ), vec3( 0.0, 1.0, 0.0 ) ) );
	vec3 light = ( sun * facing + ambient * ( 0.5 + 0.5 * normal.y ) + fromGround * ( 0.5 - 0.5 * normal.y ) + floodsOn( vWorld, normal ) ) / 3.1415927;
	vec3 color = paint.rgb * light;
	// What the surface gives off by itself (X-Plane's night texture), at its own luminance:
	// by the hour, as the lamps come on, unless the object holds it at a level of its own.
	if ( litLuminance > 0.0 ) {
		vec2 litUv = vec2( vUv.x, mix( vUv.y, 1.0 - vUv.y, litTurned ) );
		color += texture2D( litMap, litUv ).rgb * litLuminance * ( litLevel < 0.0 ? lampsOn : litLevel );
	}
	// The air between takes its share of the light and gives the horizon's in its place.
	float away = length( vWorld - cameraPosition );
	color = mix( lowSky, color, exp( - extinction * away ) );
	// Rain or snow in the air between: a veil that thickens with distance, then what falls.
	color = mix( color, lowSky, 0.45 * max( rain, snow ) * smoothstep( 20.0, 260.0, away ) );
	gl_FragColor = vec4( color + ambient / 3.1415927 * 1.6 * fallingGlint(), 1.0 );
}
`;
/**
 * The same triangles laid flat on the ground along the sun's rays. A shadow is drawn as the
 * colour of shaded ground, the concrete that is there lit by the sky alone, kept only where it
 * is darker than what is there: two shadows that overlap then darken the ground once, with no
 * stencil and no shadow map.
 */
const SHADOW_VERTEX = /* glsl */ `
uniform mat3 uvTransform;
uniform vec3 sunDirection;
varying vec2 vUv;
varying vec3 vGround;
${KEPT_CLEAR_GLSL}
void main() {
	vUv = ( uvTransform * vec3( uv, 1.0 ) ).xy;
	vec4 world = modelMatrix * vec4( keptClear( position ), 1.0 );
	vec3 ground = world.xyz - sunDirection * ( world.y / max( sunDirection.y, 0.02 ) );
	ground.y = ${SHADOW_LIFT.toFixed(3)};
	vGround = ground;
	gl_Position = projectionMatrix * viewMatrix * vec4( ground, 1.0 );
}
`;
const SHADOW_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 apronAlbedo;
// The light in shade, the sky's alone, over pi; wet concrete darkened (see outdoors).
uniform vec3 shadeLight;
uniform vec3 grassShade;
uniform vec3 lowSky;
uniform float extinction;
uniform float doorZ;
uniform vec3 hall;
varying vec2 vUv;
varying vec3 vGround;
${APRON_OUTSIDE_GLSL}
${PAVED_GLSL}
void main() {
	if ( texture2D( map, vUv ).a < 0.5 ) discard;
	// Not on the hall's own floor, which has its own shadows.
	if ( abs( vGround.x ) < hall.x && vGround.z > doorZ && vGround.z < doorZ + hall.z ) discard;
	float away = length( vGround - cameraPosition );
	float onGrass = smoothstep( -1.0, 1.0, apronOutside( vGround.xz - vec2( 0.0, doorZ ) ) );
	vec3 color = grassShade;
	// The trees' shadows, many layers deep, lie on the grass: the concrete is read only under it.
	if ( onGrass < 1.0 ) {
		vec3 concrete = pavementSize.z > 0.5 ? pavedConcrete( vGround.xz, away, apronAlbedo ) : apronAlbedo;
		concrete *= 1.0 + clamp( pavedWear( vGround.xz ), -0.35, 0.25 );
		color = mix( concrete * shadeLight, grassShade, onGrass );
	}
	gl_FragColor = vec4( mix( lowSky, color, exp( - extinction * away ) ), 1.0 );
}
`;

/** A texture's average, linear; null when it cannot be read without decoding (a PNG). */
function averageColor(source: AircraftModelTexture): Color | null {
  const mean = source.format === 'dds' ? ddsMeanColor(source.data) : null;
  return mean ? new Color(...mean) : null;
}

function nowhere(part: { positions: Float32Array }): Float32Array {
  const anchors = new Float32Array(part.positions.length);
  for (let i = 1; i < anchors.length; i += 3) anchors[i] = NOWHERE;
  return anchors;
}

export interface BuiltApron {
  object: Group;
  /** The hour's look, and whether rain has wetted the apron. */
  setSky: (sky: SkyLook, wet: boolean) => void;
  /** X-Plane's moon map and apron concrete, when the scenery came with them (see `ApronExtras`). */
  moon: Texture | null;
  pavement: Pavement | null;
  taxiLine: { map: Texture; left: number; right: number; covers: [Meters, Meters] } | null;
  /** The floodlights its masts carry, the ones that shine down, where they stand in the scene. */
  floods: Floodlight[];
  /** Whether a lamp out there flashes or turns, and so needs frames while it is dark. */
  moves: boolean;
  /**
   * The ground the parked aircraft takes on the ramp, in the scenery's own frame (from the
   * middle of the door): whatever stands there is set aside. Null keeps everything in place.
   */
  keepClear: (ground: { minX: Meters; maxX: Meters; minZ: Meters; maxZ: Meters } | null) => void;
  setTime: (seconds: Seconds) => void;
  dispose: () => void;
}

/**
 * What stands outside the hangar (see `loadApronScenery`), as a few meshes with one cheap
 * material each and their shadows on the ground.
 *
 * @param doorZ where the door stands; the scenery's own origin is the middle of the door
 * @param hall the hall's size: across the door, floor to ridge, front to back
 * @param falling the rain and snow of the outdoors it stands in (see `FALLING_GLSL`)
 * @param floods the floodlights of the outdoors it stands in (see `FLOODS_GLSL`)
 * @param roundHall for the hangar's own outside: what it holds at floor level inside the hall is left out
 */
export async function buildApron(
  model: AircraftModel,
  anisotropy: number,
  doorZ: Meters,
  hall: { width: Meters; height: Meters; depth: Meters },
  falling: FallingUniforms,
  floods: FloodUniforms,
  roundHall = false
): Promise<BuiltApron> {
  const object = new Group();
  object.position.z = doorZ;
  object.userData.placed = model.placed;
  const shadows = new Group();
  // After the sky and the ground, which are drawn last of the solid things (see `outdoors`).
  shadows.renderOrder = 2;
  object.add(shadows);
  const disposables: { dispose: () => void }[] = [];
  const shared = {
    sunDirection: { value: new Vector3(0, 1, 0) },
    sun: { value: new Color(0, 0, 0) },
    ambient: { value: new Color(0, 0, 0) },
    lowSky: { value: new Color(0, 0, 0) },
    extinction: { value: 0 },
    apronAlbedo: { value: APRON },
    shadeLight: { value: new Color(0, 0, 0) },
    pavement: { value: null as Texture | null },
    pavementSize: { value: new Vector3(1, 1, 0) },
    pavementWear: { value: null as Texture | null },
    wearSize: { value: new Vector2(1, 0) },
    grassShade: { value: new Color(0, 0, 0) },
    doorZ: { value: doorZ },
    hall: { value: new Vector3(hall.width / 2, hall.height, hall.depth) },
    keepClear: { value: new Vector4(0, 0, 0, 0) },
  };
  const maps = new Map<string, Promise<Texture | null>>();
  const mapFor = (key: string): Promise<Texture | null> => {
    const source = model.textures[key];
    if (!source) return Promise.resolve(null);
    let pending = maps.get(key);
    if (!pending) {
      pending = decodeTexture(source, true, anisotropy).catch(() => null);
      maps.set(key, pending);
    }
    return pending;
  };

  for (const part of model.parts) {
    const map = part.texture ? await mapFor(part.texture) : null;
    if (!map) continue;
    map.updateMatrix();
    const uvTransform = { value: new Matrix3().copy(map.matrix) };
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(part.normals, 3));
    geometry.setAttribute('uv', new BufferAttribute(part.uvs, 2));
    geometry.setAttribute('anchor', new BufferAttribute(part.anchors ?? nowhere(part), 3));
    const litMap = part.lit ? await mapFor(part.lit.texture) : null;
    const lit = new ShaderMaterial({
      uniforms: {
        ...shared,
        ...falling,
        ...floods,
        map: { value: map },
        uvTransform,
        litMap: { value: litMap ?? map },
        litLuminance: { value: part.lit && litMap ? nitsInScene(part.lit.nits) : 0 },
        litLevel: { value: part.lit?.level ?? -1 },
        // A night texture stored the other way up from the day one is read turned over.
        litTurned: {
          value: litMap && Math.sign(litMap.repeat.y) !== Math.sign(map.repeat.y) ? 1 : 0,
        },
        upright: { value: part.cutout ? 1 : 0 },
        roundHall: { value: roundHall ? 1 : 0 },
      },
      vertexShader: LIT_VERTEX,
      fragmentShader: LIT_FRAGMENT,
      side: part.doubleSided ? DoubleSide : FrontSide,
      // Draped triangles lie under whatever shares their height; `ATTR_poly_os` ones over it.
      polygonOffset: Boolean(part.layer),
      polygonOffsetFactor: -(part.layer ?? 0),
      polygonOffsetUnits: -(part.layer ?? 0),
    });
    object.add(new Mesh(geometry, lit));
    disposables.push(geometry, lit);
    // Paint on the ground casts no shadow.
    if ((part.layer ?? 0) < 0) continue;
    const shade = new ShaderMaterial({
      uniforms: { ...shared, map: { value: map }, uvTransform },
      vertexShader: SHADOW_VERTEX,
      fragmentShader: SHADOW_FRAGMENT,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: MinEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    const shadow = new Mesh(geometry, shade);
    // Laid out along the sun's rays, the triangles are nowhere near where the mesh's box is.
    shadow.frustumCulled = false;
    shadow.renderOrder = 2;
    shadows.add(shadow);
    disposables.push(shade);
  }

  const heads = buildSeenLamps(model.extras?.seen ?? []);
  object.add(heads.object);
  disposables.push(heads);

  const moon = model.extras?.moon ? await mapFor(model.extras.moon) : null;
  const paved = model.extras?.pavement;
  const pavedMap = paved ? await mapFor(paved.texture) : null;
  const wearMap = paved?.wear ? await mapFor(paved.wear.texture) : null;
  // Everything that reads the concrete as one colour (the far ground, the light it sends up
  // under the wings) takes the texture's own average, not a grey of its own.
  const pavedSource = paved ? model.textures[paved.texture] : undefined;
  const albedo = pavedSource ? averageColor(pavedSource) : null;
  if (albedo) shared.apronAlbedo.value = albedo;
  if (paved && pavedMap) {
    shared.pavement.value = pavedMap;
    shared.pavementSize.value.set(paved.tile[0], paved.tile[1], 1);
    shared.pavementWear.value = wearMap;
    shared.wearSize.value.set(paved.wear?.tile ?? 1, paved.wear && wearMap ? 1 : 0);
  }

  const line = model.extras?.taxiLine;
  const lineMap = line ? await mapFor(line.texture) : null;

  return {
    object,
    moon,
    taxiLine: line && lineMap ? { ...line, map: lineMap } : null,
    floods: (model.extras?.lamps ?? [])
      .filter((lamp) => lamp.direction[1] < 0)
      // The strongest first: the ground is lit by only so many (see `MOST_FLOODS`).
      .sort((a, b) => b.intensity - a.intensity)
      .map((lamp) => ({
        position: [lamp.position[0], lamp.position[1], lamp.position[2] + doorZ],
        direction: lamp.direction,
        color: lamp.color,
        intensity: lamp.intensity,
        beamCos: lamp.coneCos,
      })),
    pavement:
      paved && pavedMap
        ? {
            map: pavedMap,
            tile: paved.tile,
            wear: paved.wear && wearMap ? { map: wearMap, tile: paved.wear.tile } : null,
            albedo: albedo ?? APRON,
          }
        : null,
    moves: heads.moves,
    setTime: heads.setTime,
    keepClear: (ground) => {
      shared.keepClear.value.set(
        ground?.minX ?? 0,
        ground?.maxX ?? 0,
        ground?.minZ ?? 0,
        ground?.maxZ ?? 0
      );
    },
    setSky: (sky, wet) => {
      heads.setSky(sky);
      shared.sunDirection.value.set(...sky.sunDirection);
      shared.sun.value.copy(sky.sun);
      shared.ambient.value.copy(sky.ambient);
      shared.lowSky.value.copy(sky.lowSky);
      shared.extinction.value = sky.extinction;
      const shade = (wet ? WET_DARKENS : 1) / Math.PI;
      shared.shadeLight.value.copy(sky.ambient).multiplyScalar(shade);
      shared.grassShade.value
        .copy(GRASS)
        .multiply(sky.ambient)
        .multiplyScalar(1 / Math.PI);
      shadows.visible = sky.sunDirection[1] > LOWEST_SHADOW_SUN && sky.cover < 1;
    },
    dispose: () => {
      for (const item of disposables) item.dispose();
      for (const pending of maps.values()) void pending.then((map) => map?.dispose());
    },
  };
}
