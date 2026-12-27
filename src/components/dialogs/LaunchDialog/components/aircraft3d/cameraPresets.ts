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
  /** How far back the camera stands inside: where the whole aircraft is in view, or at the wall. */
  distance: Meters;
  /** How far back the whole aircraft is in view through the natural lens. */
  framing: Meters;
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

/** The lens an aircraft is framed through when the camera has room to step back. */
export const NATURAL_LENS: Degrees = 30;
/** The widest the lens opens when a wall keeps the camera from stepping back far enough. */
export const WIDEST_LENS: Degrees = 65;
/** The lenses a pilot may set by hand, from a long one to the widest. */
export const LENS_RANGE: { min: Degrees; max: Degrees } = { min: 15, max: WIDEST_LENS };
/** Past this the lens stretches what is near its edges: wingtips, nose and tail. */
const CRAMPED_LENS: Degrees = 42;
/** The camera stays this far inside the hangar's walls, clear of the steel frames. */
const WALL_CLEARANCE: Meters = 9;

/** Off the nose, as the preview opens. 0 is head-on. */
export const QUARTER_AZIMUTH: Degrees = 35;
/** How far out on the apron the outside view stands. */
const OUTSIDE_STANDOFF: Meters = 14;
const HEAD_ON: Radians = Math.PI;

/**
 * How far from the aircraft the outside view stands, or null without a door: a little way out
 * on the apron, and farther for an aircraft that needs it to be seen whole.
 */
export function outsideRadius(frame: CameraFrame): Meters | null {
  if (frame.doorDistance === null) return null;
  return Math.max(frame.doorDistance + OUTSIDE_STANDOFF, frame.framing);
}

/** How far back the whole of an aircraft is in view through the natural lens. */
export function framingDistance(reach: Meters): Meters {
  return reach * 1.2;
}

/**
 * The lens that keeps the whole aircraft in view from `from`: the natural one with room to
 * step back to the framing distance, wider when a wall keeps the camera closer.
 */
export function lensToFrame(framing: Meters, from: Meters): Degrees {
  const natural = Math.tan(toRadians(NATURAL_LENS) / 2);
  return Math.min(WIDEST_LENS, toDegrees(2 * Math.atan((natural * framing) / from)));
}

/** How far from the middle of a hall the camera can go before it nears a wall. */
export function roomInHall(width: Meters, depth: Meters): Meters {
  return Math.min(width, depth) / 2 - WALL_CLEARANCE;
}

/** The roof's trusses in X-Plane's hangar hang down to about this share of the hall's height. */
export const TRUSS_HEIGHT_SHARE = 0.55;
/** Room left between the top of the fin and the trusses. */
const TAIL_HEADROOM: Meters = 1;
/**
 * The sizes X-Plane's hangar is drawn at, as a share of its own: as read for light aircraft,
 * then one for narrow-bodies and one for wide-bodies. Few, since each is built once and kept.
 */
const LARGEST_HANGAR = 2.5;
export const HANGAR_SCALES = [1, 1.5, LARGEST_HANGAR] as const;

/**
 * The smallest of `HANGAR_SCALES` that gives the camera room to step back to where the whole
 * aircraft is in view (`framingDistance` from the middle, clear of the walls) and keeps its fin
 * under the trusses; the largest when none does. `reach` is the longer of span and length.
 */
export function hangarScaleFor(
  reach: Meters,
  aircraftHeight: Meters,
  hall: { width: Meters; depth: Meters; height: Meters }
): number {
  const forCamera =
    (2 * (framingDistance(reach) + WALL_CLEARANCE)) / Math.min(hall.width, hall.depth);
  const forFin = (aircraftHeight + TAIL_HEADROOM) / (hall.height * TRUSS_HEIGHT_SHARE);
  const needed = Math.max(forCamera, forFin);
  return HANGAR_SCALES.find((scale) => scale >= needed) ?? LARGEST_HANGAR;
}

/**
 * The view an aircraft is first shown from: inside the hall, unless its walls keep the camera
 * so close that the lens would bend the aircraft, which is then seen from out on the apron.
 */
export function openingView(reach: Meters, room: Meters | null): CameraPreset {
  if (room === null) return 'quarter';
  const framing = framingDistance(reach);
  return lensToFrame(framing, Math.min(framing, room)) > CRAMPED_LENS ? 'outside' : 'quarter';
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

/**
 * The steepest the camera may look down from at `radius` without rising above `ceiling`: the
 * angle from straight above. Flat along the horizon when even that is too high.
 */
export function steepestUnder(ceiling: Meters, targetY: Meters, radius: Meters): Radians {
  return Math.acos(Math.min(1, Math.max(0, (ceiling - targetY) / radius)));
}
