import { type Camera, SpotLight, Vector3 } from 'three';
import type { Candela, Lumens, Meters, Radians } from '@/types/units';
import { candelaInScene } from './photometry';

/**
 * The torch a person walking round the aircraft carries: a wide-beam work light as its maker
 * rates it under ANSI/NEMA FL 1 (Armytek Wizard C2 Pro, white: 2500 lm, 4260 cd at the middle of
 * the beam, a 70 degree hot spot inside a 120 degree spill).
 */
export const HAND_TORCH: { flux: Lumens; intensity: Candela } = { flux: 2500, intensity: 4260 };

/** The whole cone is soft edge (see `beamHalfAngle`). */
const FADES_FROM_THE_MIDDLE = 1;

/** Where the hand holds it, from the eyes: to the right and below, a little ahead. */
const IN_HAND: { right: Meters; down: Meters; ahead: Meters } = {
  right: 0.25,
  down: 0.35,
  ahead: 0.3,
};

/**
 * The half-angle of a beam that is brightest in the middle and fades evenly to nothing at its
 * edge, as a spotlight with its whole cone as soft edge does: the one width at which a beam of
 * this intensity in the middle carries exactly this much light. The fade averages a half over
 * the cone, so the light is `π * intensity * (1 - cos a)`. For the torch above that gives 71
 * degrees across, which is the hot spot its maker states. The fainter spill outside it is left
 * out: no brightness is published for it.
 */
export function beamHalfAngle(flux: Lumens, intensity: Candela): Radians {
  const covered = flux / (Math.PI * Math.max(intensity, 1e-9));
  return Math.acos(Math.min(1, Math.max(-1, 1 - covered)));
}

export interface HandTorch {
  /** The light itself, with its target: both go in the scene. */
  light: SpotLight;
  /** Lights it or puts it out. Out, it stays in the scene, so that no shader is built again. */
  setOn: (on: boolean) => void;
  /** Holds it beside the camera, shining where the camera looks. */
  follow: (camera: Camera) => void;
  dispose: () => void;
}

export function createHandTorch(): HandTorch {
  const light = new SpotLight(
    0xffffff,
    0,
    0,
    beamHalfAngle(HAND_TORCH.flux, HAND_TORCH.intensity),
    FADES_FROM_THE_MIDDLE
  );
  const ahead = new Vector3();
  return {
    light,
    setOn(on) {
      light.intensity = on ? candelaInScene(HAND_TORCH.intensity) : 0;
    },
    follow(camera) {
      camera.getWorldDirection(ahead);
      light.position
        .set(IN_HAND.right, -IN_HAND.down, -IN_HAND.ahead)
        .applyQuaternion(camera.quaternion)
        .add(camera.position);
      light.target.position.copy(light.position).add(ahead);
      light.target.updateMatrixWorld();
    },
    dispose: () => light.dispose(),
  };
}
