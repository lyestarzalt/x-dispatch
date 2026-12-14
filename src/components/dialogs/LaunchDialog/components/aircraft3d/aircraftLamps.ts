import {
  AdditiveBlending,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SpotLight,
  Uniform,
  Vector2,
} from 'three';
import type { AircraftLight } from '@/types/aircraftModel';
import { BEAM_EDGE_SOFTNESS, EXPOSURE, WIDEST_BEAM } from './buildHangar';
import { type LampCard, lampCards } from './lampGlow';

/**
 * A lamp sits on the skin, so its glow is drawn nearer the eye than the lamp itself, by the
 * glow's own radius and at least this much: the skin around it does not cut the glow in half,
 * and a wing in front still hides it.
 */
const LEAST_LIFT_M = 0.25;
/**
 * An aimed lamp can sit deep behind its lens (the 737's wing-root landing lights), and shows only
 * from in front, where little else stands in the way: its glow comes this far forward.
 */
const AIMED_LIFT_M = 2;
/**
 * Seen from outside its beam a lamp still shows its lit lens, this much of its full glow, down
 * to nothing from side-on. X-Plane's light table gives the beam alone; this is the preview's.
 */
const LENS_SHARE = 0.12;
/** The beam's edge is soft over this much of the cosine. */
const BEAM_EDGE = 0.12;
/**
 * Every lamp that lights the hall is paid for on every pixel, so only the strongest few do: an
 * airliner's landing and taxi lights are within it.
 */
const MOST_BEAMS = 8;
/**
 * A landing light is made to be seen from miles away: at the exposure the hall's own lamps are
 * drawn at, one would burn the floor white as far as the door. A camera cannot hold both, so the
 * beams are drawn five stops down, the brightest thing on the floor without burning it.
 */
const BEAM_SHARE = 1 / 32;
/** Which of the two flashing sets a card belongs to: 0 steady, 1 beacon, 2 strobe. */
const FLASH_SET: Partial<Record<LampCard['kind'], number>> = { beacon: 1, strobe: 2 };

const VERTEX = /* glsl */ `
  attribute vec3 centre;
  attribute vec3 tint;
  attribute vec4 beam;
  attribute float reach;
  attribute vec2 shape;
  attribute float flashSet;
  uniform vec2 flashing;
  varying vec2 vAt;
  varying vec3 vTint;
  varying vec2 vShape;

  void main() {
    vec4 world = modelMatrix * vec4(centre, 1.0);
    float seen = flashSet < 0.5 ? 1.0 : flashSet < 1.5 ? flashing.x : flashing.y;
    float lift = max(${LEAST_LIFT_M}, reach);
    // A beam of cosine -1 shines all round.
    if (beam.w > -1.0) {
      lift = max(lift, ${AIMED_LIFT_M}.0);
      float facing = dot(normalize(cameraPosition - world.xyz), normalize(mat3(modelMatrix) * beam.xyz));
      float inBeam = smoothstep(beam.w - ${BEAM_EDGE}, beam.w, facing);
      seen *= max(inBeam, ${LENS_SHARE} * smoothstep(0.0, 0.5, facing));
    }
    vec4 eye = viewMatrix * world;
    eye.xyz *= max(0.5, 1.0 - lift / length(eye.xyz));
    eye.xy += position.xy * 2.0 * reach;
    vAt = position.xy * 2.0;
    vTint = tint * seen;
    vShape = shape;
    gl_Position = projectionMatrix * eye;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vTint;
  varying vec2 vShape;

  void main() {
    float r = length(vAt);
    // A small hot heart, a soft glare round it, and nothing at the rim of the card.
    float heart = exp(-r * r * 90.0);
    float glare = 0.08 * exp(-r * 5.0) * (1.0 - smoothstep(0.7, 1.0, r));
    gl_FragColor = vec4(vTint * (heart * vShape.x + glare * vShape.y), 1.0);
  }
`;

export interface BuiltLamps {
  object: Group;
  /** Some of the lamps flash (see `flashAt`). */
  flashes: boolean;
  /** Lights or darkens the beacons and the strobes. */
  setFlash: (beacon: boolean, strobe: boolean) => void;
  dispose: () => void;
}

/** The beam a landing or taxi light throws on what is in front of it. */
function beamOf(card: LampCard): SpotLight | null {
  if (!card.direction || card.glare === 0) return null;
  const brightest = Math.max(...card.color, 1e-6);
  const spot = new SpotLight(
    new Color(...card.color).multiplyScalar(1 / brightest),
    card.intensity * EXPOSURE * BEAM_SHARE,
    0,
    Math.min(Math.acos(Math.min(1, Math.max(0, card.coneCos))), WIDEST_BEAM),
    BEAM_EDGE_SOFTNESS
  );
  const [x, y, z] = card.position;
  spot.position.set(x, y, z);
  spot.target.position.set(x + card.direction[0], y + card.direction[1], z + card.direction[2]);
  return spot;
}

/**
 * The aircraft's lamps lit: glowing cards that always face the camera (see `lampCards`), in each
 * lamp's own colour, bright enough at the heart to bloom, and dimmed from outside its beam. All
 * of them are one draw. The landing and taxi lights also light the hall, from the candela the
 * aircraft gives them (see `BEAM_SHARE`), and without shadows: the beam leaves a lamp set inside
 * the wing as if its lens were open. A lamp folded away stays dark (see `isStowed`). Position lights, beacons and
 * strobes are thousands of times weaker and light nothing.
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
  const tint = new Float32Array(cards.length * 3);
  const beam = new Float32Array(cards.length * 4);
  const reach = new Float32Array(cards.length);
  const shape = new Float32Array(cards.length * 2);
  const flashSet = new Float32Array(cards.length);
  cards.forEach((lamp, i) => {
    const brightest = Math.max(...lamp.color, 1e-6);
    centre.set(lamp.position, i * 3);
    tint.set(
      lamp.color.map((channel) => channel / brightest),
      i * 3
    );
    beam.set([...(lamp.direction ?? [0, 0, 0]), lamp.direction ? lamp.coneCos : -1], i * 4);
    reach[i] = lamp.radius;
    shape.set([lamp.heart, lamp.glare], i * 2);
    flashSet[i] = FLASH_SET[lamp.kind] ?? 0;
  });
  geometry.setAttribute('centre', new InstancedBufferAttribute(centre, 3));
  geometry.setAttribute('tint', new InstancedBufferAttribute(tint, 3));
  geometry.setAttribute('beam', new InstancedBufferAttribute(beam, 4));
  geometry.setAttribute('reach', new InstancedBufferAttribute(reach, 1));
  geometry.setAttribute('shape', new InstancedBufferAttribute(shape, 2));
  geometry.setAttribute('flashSet', new InstancedBufferAttribute(flashSet, 1));

  const flashing = new Uniform(new Vector2(1, 1));
  const material = new ShaderMaterial({
    uniforms: { flashing },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const glows = new Mesh(geometry, material);
  // The cards are placed in the shader, so the geometry's own bounds say nothing.
  glows.frustumCulled = false;
  const object = new Group();
  object.add(glows);

  const beams = cards
    .filter((lamp) => lamp.kind === 'landing' || lamp.kind === 'taxi')
    .sort((a, b) => b.intensity - a.intensity)
    .slice(0, MOST_BEAMS)
    .map(beamOf)
    .filter((beam) => beam !== null);
  for (const beam of beams) object.add(beam, beam.target);

  return {
    object,
    flashes: flashSet.some((set) => set > 0),
    setFlash: (beacon, strobe) => flashing.value.set(beacon ? 1 : 0, strobe ? 1 : 0),
    dispose: () => {
      geometry.dispose();
      card.dispose();
      material.dispose();
      beams.forEach((beam) => beam.dispose());
    },
  };
}
