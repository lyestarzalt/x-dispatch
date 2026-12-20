import {
  AdditiveBlending,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SpotLight,
  Uniform,
  Vector2,
  Vector3,
} from 'three';
import type { AircraftLight } from '@/types/aircraftModel';
import { type LampBeam, type LampCard, lampBeams, lampCards } from './lampGlow';
import {
  BEAM_EDGE_SOFTNESS,
  BRIGHTEST_STORED,
  POINT_LAMP_GLSL,
  candelaInScene,
  drawnHeightPx,
  intensityColor,
  spotCone,
} from './photometry';

/**
 * A lamp sits on the skin, so its disc is drawn nearer the eye than the lamp itself, by the
 * disc's own radius and at least this much: the skin around it does not cut the disc in half,
 * and a wing in front still hides it.
 */
const LEAST_LIFT_M = 0.25;
/**
 * An aimed lamp can sit deep behind its lens (the 737's wing-root landing lights), and shows only
 * from in front, where little else stands in the way: its disc comes this far forward.
 */
const AIMED_LIFT_M = 2;
/**
 * Every lamp that lights the hall is paid for on every pixel, so only the strongest few do: an
 * airliner's landing and taxi lights are within it.
 */
const MOST_BEAMS = 8;
/** Which of the two flashing sets a card belongs to: 0 steady, 1 beacon, 2 strobe. */
const FLASH_SET: Partial<Record<LampCard['kind'], number>> = { beacon: 1, strobe: 2 };

const VERTEX = /* glsl */ `
  attribute vec3 centre;
  attribute vec3 intensity;
  attribute vec4 beam;
  attribute vec2 edge;
  attribute float lens;
  attribute float flashSet;
  uniform vec2 flashing;
  uniform float bufferHeight;
  varying vec2 vAt;
  varying vec3 vLuminance;
  ${POINT_LAMP_GLSL}

  void main() {
    vec4 world = modelMatrix * vec4( centre, 1.0 );
    float seen = flashSet < 0.5 ? 1.0 : flashSet < 1.5 ? flashing.x : flashing.y;
    float lift = LEAST_LIFT;
    // A beam of cosine -1 shines all round; an aimed one gives its candela inside its cone,
    // fading out at the cone's edge as its light on the floor does.
    if ( beam.w > -1.0 ) {
      lift = AIMED_LIFT;
      float facing = dot( normalize( cameraPosition - world.xyz ), normalize( mat3( modelMatrix ) * beam.xyz ) );
      seen *= smoothstep( edge.x, edge.y, facing );
    }
    vec4 eye = viewMatrix * world;
    float depth = length( eye.xyz );
    float radius = lampDisc( lens, depth, projectionMatrix[ 1 ][ 1 ] );
    lift = max( lift, radius );
    // Brought nearer, the disc would look larger and give the eye more light than the lamp:
    // its luminance comes down by the square of how much nearer, so the candela stays the same.
    float nearer = max( 0.5, 1.0 - lift / depth );
    eye.xyz *= nearer;
    eye.xy += position.xy * 2.0 * radius;
    vAt = position.xy * 2.0;
    vLuminance = min( intensity * seen * nearer * nearer / ( 3.1415927 * radius * radius ), vec3( BRIGHTEST ) );
    gl_Position = projectionMatrix * eye;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vLuminance;

  void main() {
    if ( length( vAt ) > 1.0 ) discard;
    gl_FragColor = vec4( vLuminance, 1.0 );
  }
`;

/**
 * The lamp discs live on this layer alone, which the view's camera turns on and the floor
 * mirror's does not. A disc is a lens a few centimetres across at up to millions of cd/m²: the
 * mirror's blur would spread it over the floor in blocks, where its light belongs to nothing.
 * The landing and taxi beams stay on the default layer, so the floor reflects them through its
 * own shading. (The sun's shade uses layer 2, see `buildHangar`.)
 */
export const LAMP_LAYER = 3;

export interface BuiltLamps {
  object: Group;
  /** The landing and taxi lights' beams, as the lights that throw them. */
  beams: SpotLight[];
  /** Some of the lamps flash (see `flashAt`). */
  flashes: boolean;
  /** Lights or darkens the beacons and the strobes. */
  setFlash: (beacon: boolean, strobe: boolean) => void;
  /**
   * Moves the lamps that ride on a moving part (a landing light on a gear leg) with it:
   * `carriedBy` gives where a part now is from where it rests, null for one that is not there.
   */
  carry: (carriedBy: (part: number) => Matrix4 | null) => void;
  dispose: () => void;
}

/** The beam a landing or taxi light throws on what is in front of it, at its own candela. */
function beamOf(lamp: LampBeam): SpotLight {
  const brightest = Math.max(...lamp.color, 1e-6);
  const spot = new SpotLight(
    new Color(...lamp.color).multiplyScalar(1 / brightest),
    candelaInScene(lamp.intensity),
    0,
    spotCone(lamp.coneCos).angle,
    BEAM_EDGE_SOFTNESS
  );
  const [x, y, z] = lamp.position;
  spot.position.set(x, y, z);
  spot.target.position.set(x + lamp.direction[0], y + lamp.direction[1], z + lamp.direction[2]);
  return spot;
}

/**
 * The aircraft's lamps lit: each a disc the size of its lens that always faces the camera (see
 * `lampCards`), in its own colour, at the candela the aircraft declares for it, and dark from
 * outside its beam. All of them are one draw. The landing and taxi lights also light the hall at
 * that candela, without shadows: the beam leaves a lamp set inside the wing as if its lens were
 * open. A lamp folded away stays dark (see `isStowed`). Position lights, beacons and strobes are
 * thousands of times weaker and light nothing.
 */
export function buildAircraftLamps(lights: AircraftLight[]): BuiltLamps | null {
  const cards = lampCards(lights);
  if (cards.length === 0) return null;
  const card = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = card.index;
  geometry.setAttribute('position', card.getAttribute('position'));
  geometry.instanceCount = cards.length;

  const centre = new Float32Array(cards.length * 3);
  const intensity = new Float32Array(cards.length * 3);
  const beam = new Float32Array(cards.length * 4);
  const edge = new Float32Array(cards.length * 2);
  const lens = new Float32Array(cards.length);
  const flashSet = new Float32Array(cards.length);
  cards.forEach((lamp, i) => {
    centre.set(lamp.position, i * 3);
    intensity.set(intensityColor(lamp.color, lamp.intensity), i * 3);
    beam.set([...(lamp.direction ?? [0, 0, 0]), lamp.direction ? lamp.coneCos : -1], i * 4);
    const { coneCos, penumbraCos } = spotCone(lamp.coneCos);
    edge.set([coneCos, penumbraCos], i * 2);
    lens[i] = lamp.radius;
    flashSet[i] = FLASH_SET[lamp.kind] ?? 0;
  });
  const centres = new InstancedBufferAttribute(centre, 3);
  const aims = new InstancedBufferAttribute(beam, 4);
  geometry.setAttribute('centre', centres);
  geometry.setAttribute('intensity', new InstancedBufferAttribute(intensity, 3));
  geometry.setAttribute('beam', aims);
  geometry.setAttribute('edge', new InstancedBufferAttribute(edge, 2));
  geometry.setAttribute('lens', new InstancedBufferAttribute(lens, 1));
  geometry.setAttribute('flashSet', new InstancedBufferAttribute(flashSet, 1));

  const flashing = new Uniform(new Vector2(1, 1));
  const bufferHeight = new Uniform(1);
  const material = new ShaderMaterial({
    uniforms: { flashing, bufferHeight },
    defines: {
      LEAST_LIFT: LEAST_LIFT_M.toFixed(2),
      AIMED_LIFT: AIMED_LIFT_M.toFixed(2),
      BRIGHTEST: BRIGHTEST_STORED.toFixed(1),
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const discs = new Mesh(geometry, material);
  // The cards are placed in the shader, so the geometry's own bounds say nothing.
  discs.frustumCulled = false;
  discs.layers.set(LAMP_LAYER);
  // The disc's size in pixels needs the height of what is drawn into.
  discs.onBeforeRender = (renderer) => {
    bufferHeight.value = drawnHeightPx(renderer);
  };
  const object = new Group();
  object.add(discs);

  const thrown = lampBeams(lights).slice(0, MOST_BEAMS);
  const beams = thrown.map(beamOf);
  for (const spot of beams) object.add(spot, spot.target);
  const at = new Vector3();
  const along = new Vector3();
  const carry: BuiltLamps['carry'] = (carriedBy) => {
    cards.forEach((lamp, i) => {
      const carried = lamp.part === undefined ? null : carriedBy(lamp.part);
      if (!carried) return;
      at.fromArray(lamp.position)
        .applyMatrix4(carried)
        .toArray(centre, i * 3);
      if (lamp.direction)
        along
          .fromArray(lamp.direction)
          .transformDirection(carried)
          .toArray(beam, i * 4);
    });
    centres.needsUpdate = true;
    aims.needsUpdate = true;
    thrown.forEach((lamp, i) => {
      const carried = lamp.part === undefined ? null : carriedBy(lamp.part);
      const spot = beams[i];
      if (!carried || !spot) return;
      spot.position.fromArray(lamp.position).applyMatrix4(carried);
      along.fromArray(lamp.direction).transformDirection(carried);
      spot.target.position.copy(spot.position).add(along);
    });
  };

  return {
    object,
    beams,
    flashes: flashSet.some((set) => set > 0),
    setFlash: (beacon, strobe) => flashing.value.set(beacon ? 1 : 0, strobe ? 1 : 0),
    carry,
    dispose: () => {
      geometry.dispose();
      card.dispose();
      material.dispose();
      beams.forEach((spot) => spot.dispose());
    },
  };
}
