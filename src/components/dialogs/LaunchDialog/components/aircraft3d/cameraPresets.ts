import { toDegrees, toRadians } from '@/lib/utils/geomath/sphere';
import { signedAngleDelta, smoothstep } from '@/lib/utils/math';
import type { Degrees, Meters, Radians } from '@/types/units';

/** Places the camera can be sent to. `outside` stands on the apron and looks in through the door. */
export const CAMERA_PRESETS = ['quarter', 'front', 'side', 'rear', 'top', 'outside'] as const;
export type CameraPreset = (typeof CAMERA_PRESETS)[number];

/**
 * Where the camera is, about the point it turns around: three.js's spherical angles, `theta`
 * around the vertical from the tail (the nose points to negative z, so head-on is half a turn)
 * and `phi` down from straight above.
 */
export interface CameraPose {
  theta: Radians;
  phi: Radians;
  radius: Meters;
}

export interface CameraFrame {
  /** How far back the whole aircraft is in view. */
  distance: Meters;
  /** Height of the camera above the floor for the views taken standing. */
  eyeHeight: Meters;
  /** Height of the point the camera turns around. */
  targetY: Meters;
  /** The steepest the camera may look down from. */
  steepestPhi: Radians;
  /** The highest the camera may go: under the roof's trusses. Null when nothing is overhead. */
  ceiling: Meters | null;
  /** From the aircraft to the hangar door; null when the hangar has no door to stand beyond. */
  doorDistance: Meters | null;
}

/** Off the nose, as the preview opens. 0 is head-on. */
export const QUARTER_AZIMUTH: Degrees = 35;
/** How far out on the apron the outside view stands. */
const OUTSIDE_STANDOFF: Meters = 14;
const HEAD_ON: Radians = Math.PI;

/** How far from the aircraft the outside view stands, or null without a door. */
export function outsideRadius(frame: CameraFrame): Meters | null {
  return frame.doorDistance === null ? null : frame.doorDistance + OUTSIDE_STANDOFF;
}

function standing(theta: Radians, radius: Meters, frame: CameraFrame): CameraPose {
  const rise = Math.min(1, Math.max(-1, (frame.eyeHeight - frame.targetY) / radius));
  return { theta, phi: Math.acos(rise), radius };
}

/** As far up as the framing distance, or as the ceiling allows. */
function overhead(frame: CameraFrame): Meters {
  if (frame.ceiling === null) return frame.distance;
  const room = (frame.ceiling - frame.targetY) / Math.cos(frame.steepestPhi);
  return Math.min(frame.distance, Math.max(room, 1));
}

/** The pose of a preset. `outside` without a door falls back to head-on. */
export function presetPose(preset: CameraPreset, frame: CameraFrame): CameraPose {
  switch (preset) {
    case 'quarter':
      return standing(HEAD_ON - toRadians(QUARTER_AZIMUTH), frame.distance, frame);
    case 'front':
      return standing(HEAD_ON, frame.distance, frame);
    case 'side':
      return standing(Math.PI / 2, frame.distance, frame);
    case 'rear':
      return standing(0, frame.distance, frame);
    case 'top':
      // Side-on from above: the fuselage lies along the wider side of the picture.
      return { theta: Math.PI / 2, phi: frame.steepestPhi, radius: overhead(frame) };
    case 'outside':
      return standing(HEAD_ON, outsideRadius(frame) ?? frame.distance, frame);
  }
}

/** The pose a share `t` (0 to 1) of the way between two, eased, turning the shorter way round. */
export function poseBetween(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const eased = smoothstep(t);
  const turn = toRadians(signedAngleDelta(toDegrees(from.theta), toDegrees(to.theta)));
  return {
    theta: from.theta + turn * eased,
    phi: from.phi + (to.phi - from.phi) * eased,
    radius: from.radius + (to.radius - from.radius) * eased,
  };
}
