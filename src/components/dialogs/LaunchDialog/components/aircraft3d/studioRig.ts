import { type Object3D, SpotLight, Vector3 } from 'three';
import { clamp } from '@/lib/utils/math';
import type { Lux, Meters, Radians } from '@/types/units';
import { candelaInScene } from './photometry';

/**
 * The film's key falls on the subject as strong as the light the hall gives it, the light the
 * camera is exposed for: lit side and dawn together a stop over the hall, enough to model the
 * aircraft without white paint going to white.
 */
export const KEY_OVER_HALL = 1;
/** The back light a stop over the key, where rims are usually set, for an edge that reads. */
export const RIM_OVER_KEY = 2;

/** The key is warm, the low sun's colour; the rim cool, the colour of the sky behind. */
const KEY_COLOUR = 0xffdcc0;
const RIM_COLOUR = 0xc8d6ff;

/** The key stands round from the camera, to its left, and above the subject. */
const KEY_ROUND: Radians = Math.PI / 4;
const KEY_UP: Radians = (25 * Math.PI) / 180;
/** The rim stands behind the subject, off to the camera's right, higher than the key. */
const RIM_ROUND: Radians = (145 * Math.PI) / 180;
const RIM_UP: Radians = (40 * Math.PI) / 180;
/** A beam a little wider than its subject, so its edge never crosses it. */
const BEAM_OVER_SUBJECT = 0.65;
const NARROWEST_BEAM: Radians = (5 * Math.PI) / 180;
const WIDEST_BEAM: Radians = (60 * Math.PI) / 180;
const BEAM_SOFT_EDGE = 0.5;

export interface StudioRig {
  /** The lamps and their aims: all go in the scene, and stay there once used. */
  objects: Object3D[];
  /**
   * Lights `subject`, `size` across, for a camera at `eye`, with `key` falling on it from the
   * camera's left and above and the rim from behind, however far the lamps stand. A key of 0
   * puts them out.
   */
  aim: (eye: Vector3, subject: Vector3, size: Meters, key: Lux) => void;
  dispose: () => void;
}

/**
 * The film's own lamps, a key and a rim, set about the subject from where the camera stands, as
 * a crew relights each set-up. Out, they stay in the scene, dark, so that no shader is built
 * again. They throw no shadow: each shadow takes a texture unit in every surface's shader, and
 * the hall's lamps and the sun already take so many that one more left surfaces undrawn.
 */
export function createStudioRig(): StudioRig {
  const key = new SpotLight(KEY_COLOUR, 0, 0, NARROWEST_BEAM, BEAM_SOFT_EDGE);
  const rim = new SpotLight(RIM_COLOUR, 0, 0, NARROWEST_BEAM, BEAM_SOFT_EDGE);
  const toEye = new Vector3();
  const right = new Vector3();
  const up = new Vector3(0, 1, 0);
  const way = new Vector3();

  /** A spot at `distance` from the subject, `round` from the camera's side and `rise` above it. */
  const place = (
    spot: SpotLight,
    subject: Vector3,
    distance: Meters,
    size: Meters,
    round: Radians,
    rise: Radians,
    lux: Lux
  ) => {
    way
      .copy(toEye)
      .multiplyScalar(Math.cos(round))
      .addScaledVector(right, -Math.sin(round))
      .multiplyScalar(Math.cos(rise))
      .addScaledVector(up, Math.sin(rise))
      .normalize();
    spot.position.copy(subject).addScaledVector(way, distance);
    spot.target.position.copy(subject);
    spot.target.updateMatrixWorld();
    spot.angle = clamp(
      Math.atan((BEAM_OVER_SUBJECT * size) / distance),
      NARROWEST_BEAM,
      WIDEST_BEAM
    );
    // Candela for that light at that distance: E = I / d².
    spot.intensity = candelaInScene(lux * distance * distance);
  };

  return {
    objects: [key, key.target, rim, rim.target],
    aim(eye, subject, size, lux) {
      const shown = Math.max(0, lux);
      toEye.copy(eye).sub(subject).setY(0);
      if (toEye.lengthSq() < 1e-9) toEye.set(0, 0, -1);
      toEye.normalize();
      // The camera's right, level: the key goes round to the other side.
      right.crossVectors(up, toEye).normalize();
      const distance = Math.max(eye.distanceTo(subject), size);
      place(key, subject, distance, size, KEY_ROUND, KEY_UP, shown);
      place(rim, subject, distance, size, -RIM_ROUND, RIM_UP, RIM_OVER_KEY * shown);
    },
    dispose() {
      key.dispose();
      rim.dispose();
    },
  };
}
