import type { MovingControl } from '@/lib/aircraftModel/movingParts';
import { toDegrees, toRadians } from '@/lib/utils/geomath/sphere';
import { clamp, smoothstep } from '@/lib/utils/math';
import type { Degrees, Meters, Millimeters, Radians, Seconds } from '@/types/units';
import type { SunPlace } from './skyLook';

/** A point in the preview's world: x right wing, y up from the floor, z towards the tail. */
export type TourPoint = [Meters, Meters, Meters];

/** A part of the aircraft a shot is framed on: its middle, and how wide and tall it stands. */
export interface TourSubject {
  at: TourPoint;
  width: Meters;
  height: Meters;
}

/** The parts the film is shot on. The cockpit and the gear are left out where none is known. */
export interface TourSubjects {
  nose: TourSubject;
  cockpit: TourSubject | null;
  wing: TourSubject;
  gear: TourSubject | null;
  side: TourSubject;
  fin: TourSubject;
  whole: TourSubject;
}

/** The aircraft and the hall a tour is filmed in, all in the preview's world. */
export interface TourStage {
  subjects: TourSubjects;
  /** The canvas's width over its height. The film fills its width, between black bars. */
  aspect: number;
  /**
   * The view the pilot is handed back: the camera orbits the aircraft to it. Spherical angles as
   * three.js gives them, `endTheta` round the vertical from the tail, `phi` down from above.
   * `lens` is the vertical field of view.
   */
  orbit: { target: TourPoint; radius: Meters; phi: Radians; endTheta: Radians; lens: Degrees };
  /** How far the camera may go from the middle of the hall before it nears a wall. */
  halfWidth: Meters;
  halfDepth: Meters;
  /** The highest the camera may go. */
  ceiling: Meters;
}

/**
 * Whether the camera at `from` sees `to` with nothing of the aircraft in between, short of the
 * last `near` metres, where the subject's own surface is.
 */
export type ClearView = (from: TourPoint, to: TourPoint, near: Meters) => boolean;

/** Where the camera is, what it aims at, and what it frames. */
export interface ShotFrame {
  position: TourPoint;
  look: TourPoint;
  /** The canvas's vertical field of view. */
  lens: Degrees;
  /** The part being filmed, for the film's lamps to light. */
  subject: TourPoint;
  subjectSize: Meters;
  /** How bright the film's lamps are, 0 to 1. */
  rig: number;
  /** How far the parts the shot moves are out, 0 to 1; null when it moves none. */
  parts: Partial<Record<MovingControl, number>> | null;
}

export interface Shot {
  /** The shot's name in its film, for the line spoken over it; none in the general tour. */
  id?: string;
  durationS: Seconds;
  /** The frame a share `t` (0 to 1) of the way through the shot. */
  at: (t: number) => ShotFrame;
}

/**
 * How the hall is lit for an act: under the dawn sky with the hall's lamps out and the floor
 * polished, the film's lamps on the aircraft and the exposure held.
 */
export type TourLook = 'studio';

/**
 * The tour's sky: a quarter of an hour before sunrise, the sun a few degrees under the horizon
 * ahead of the nose, so the sky through the door and the windows is the pink of dawn and the
 * polished floor gives it back.
 */
export const TOUR_SUN: SunPlace = { altitude: -3, bearing: 20 };

/**
 * The film is exposed a stop under the meter, as for a white car on a dark set: white paint keeps
 * its shading and its shine instead of going flat white.
 */
export const TOUR_EXPOSURE = 0.5;

/** The hangar as the pilot set it, as far as the film takes it over. */
export interface HallSet {
  doorOpen: boolean;
  /** The aircraft's own lights (beacon, strobes, navigation). */
  aircraftLights: boolean;
}

/**
 * The film's own set while a tour runs, whatever the pilot chose: the door open for the dawn to
 * come in, and the aircraft dark, since a strobe flashing through a shot reads as a fault. The
 * pilot's own set comes back when the tour ends.
 */
export function filmSet(own: HallSet, touring: boolean): HallSet {
  return touring ? { doorOpen: true, aircraftLights: false } : own;
}

/** Shots filmed under one light. Between two acts the picture goes dark while the light changes. */
export interface TourAct {
  look: TourLook;
  shots: Shot[];
}

/** A shot's parts begin to move this far into it and are in place by this far. */
const PARTS_START = 0.15;
const PARTS_END = 0.85;
/** The film's frame: 2.39 wide to 1 high, the canvas's full width between bars. */
export const FILM_ASPECT = 2.39;
/** The least height of the film's bars: one line of subtitle with room above and below it. */
export const FILM_SUBTITLE_PX = 56;

/**
 * The height of each of the film's bars over a frame `widthPx` by `heightPx`: what crops it to
 * the film's shape, and never less than a line of subtitle needs, so the narration is always
 * read on black, also in a frame as wide as the film or wider.
 */
export function filmBarPx(widthPx: number, heightPx: number): number {
  return Math.max(FILM_SUBTITLE_PX, (heightPx - widthPx / FILM_ASPECT) / 2);
}
/** How long the closing orbit takes, unless its line needs longer. */
const FINALE_S: Seconds = 9;
/** How long the picture takes to come up from black at an act's start, or go to black at its end. */
export const TOUR_FADE_S: Seconds = 0.6;
/**
 * The width of a Super 35 frame, which the focal lengths below are given for, so that 50 mm here
 * frames what a 50 mm lens frames on a cinema camera.
 */
const SENSOR_WIDTH: Millimeters = 24.89;
/** The widest lens a shot is taken with when the walls keep the camera close. */
const WIDEST_FOCAL: Millimeters = 18;
/** A subject never fills more than this share of the frame's height. */
const HEIGHT_FILL = 0.8;
/** The camera keeps this far off the floor and this far under the roof. */
const FLOOR_CLEARANCE: Meters = 0.3;
const ROOF_CLEARANCE: Meters = 1;
/** How far the closing orbit swings round to the view it ends on. */
const ORBIT_SWEEP: Radians = toRadians(100);
/**
 * Where a shot that does not fit is tried next: the same lens from a little further round the
 * subject, since the lens is what gives a shot its look; then wider lenses, which bring the
 * camera closer for the same framing.
 */
const OTHER_SIDES: Degrees[] = [0, 15, -15, 30, -30];
const WIDER: number[] = [1, 0.8, 0.65];

/** A camera move, all of it about the planned framing: half before it, half after. */
export type Move =
  /** In along the line of sight, by this share of the distance. */
  | { kind: 'push'; share: number }
  /** Sideways, to the camera's right, by this share of the distance; the aim along with it or not. */
  | { kind: 'truck'; share: number; aimFollows: boolean }
  /** Straight up, by this share of the distance, the aim held. */
  | { kind: 'rise'; share: number }
  /** Round the subject, towards the right wing, the aim held. */
  | { kind: 'arc'; turn: Degrees };

/** A moving part the shot runs out (or in) while it is filmed. */
export interface PartMove {
  control: MovingControl;
  from: number;
  to: number;
}

/** One shot as a film script gives it. */
export interface ShotPlan {
  /** The shot's name in its film, for the line spoken over it. */
  id?: string;
  subject: TourSubject;
  focal: Millimeters;
  /** Where the camera stands from the subject: round from dead ahead of the nose towards the right wing. */
  azimuth: Degrees;
  /** Up from level with the subject; below it when negative. */
  elevation: Degrees;
  /** The share of the frame's width the subject spans. */
  fill: number;
  /** The subject on the left third of the frame, in the middle, or on the right third. */
  third: -1 | 0 | 1;
  move: Move;
  durationS: Seconds;
  /** How bright the film's lamps are through the shot; full when left out. */
  rig?: (t: number) => number;
  /** Parts moved through the shot: they start once it is under way and settle before its end. */
  parts?: PartMove[];
}

type Vector = [number, number, number];

function add(a: Vector, b: Vector, scale = 1): TourPoint {
  return [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
}

/** The way from a subject out to a camera at this azimuth and elevation. */
function outward(azimuth: Radians, elevation: Radians): Vector {
  return [
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  ];
}

/** The camera's right, level, when it looks back along `outward(azimuth, …)`. */
function rightOf(azimuth: Radians): Vector {
  return [-Math.cos(azimuth), 0, -Math.sin(azimuth)];
}

/**
 * The shot a plan makes from this side and with this lens. The camera stands as far off as the
 * subject needs to fill its share of the frame (and fit its height), and the lens does not change
 * through the shot: the framing comes from where the camera stands, never from a zoom.
 */
function placeShot(plan: ShotPlan, stage: TourStage, azimuth: Degrees, focal: Millimeters): Shot {
  const tanAcross = SENSOR_WIDTH / (2 * focal);
  const tanUp = tanAcross / FILM_ASPECT;
  const { at: subject, width, height } = plan.subject;
  const distance = Math.max(
    width / (2 * plan.fill * tanAcross),
    height / (2 * HEIGHT_FILL * tanUp)
  );
  const lens = toDegrees(2 * Math.atan(tanAcross / stage.aspect));
  const elevation = toRadians(plan.elevation);
  const subjectSize = Math.max(width, height);
  // The aim sits off the subject by a sixth of the frame, which puts the subject on a third.
  const offThird = (-plan.third * 2 * distance * tanAcross) / 6;
  const { move } = plan;
  return {
    id: plan.id,
    durationS: plan.durationS,
    at: (t) => {
      const along = t - 0.5;
      const turned = toRadians(azimuth + (move.kind === 'arc' ? move.turn * along : 0));
      const out = outward(turned, elevation);
      const right = rightOf(turned);
      const far = distance * (move.kind === 'push' ? 1 - move.share * along : 1);
      let position = add(subject, out, far);
      let look = add(subject, right, offThird);
      if (move.kind === 'truck') {
        position = add(position, right, move.share * distance * along);
        if (move.aimFollows) look = add(look, right, move.share * distance * along);
      } else if (move.kind === 'rise') {
        position = add(position, [0, 1, 0], move.share * distance * along);
      }
      const travel = smoothstep(t, PARTS_START, PARTS_END);
      const parts = plan.parts?.length
        ? Object.fromEntries(
            plan.parts.map(({ control, from, to }) => [control, from + (to - from) * travel])
          )
        : null;
      return { position, look, lens, subject, subjectSize, rig: plan.rig?.(t) ?? 1, parts };
    },
  };
}

function insideHall(stage: TourStage, [x, y, z]: TourPoint): boolean {
  return (
    Math.abs(x) <= stage.halfWidth &&
    Math.abs(z) <= stage.halfDepth &&
    y >= FLOOR_CLEARANCE &&
    y <= stage.ceiling - ROOF_CLEARANCE
  );
}

/** At its start, middle and end the camera is in the hall and sees its subject. */
function fits(shot: Shot, stage: TourStage, clear: ClearView): boolean {
  return [0, 0.5, 1].every((t) => {
    const frame = shot.at(t);
    return (
      insideHall(stage, frame.position) &&
      clear(frame.position, frame.subject, frame.subjectSize / 2)
    );
  });
}

/**
 * The plan as shot, or as near to it as the hall and the aircraft allow: never a camera pushed
 * against a wall or into the wing, which spoils the framing, but the camera moved round the
 * subject a little, or else a wider lens from closer in, as a camera crew does on a cramped set.
 * Null when nothing works: the shot is dropped.
 */
function shoot(plan: ShotPlan, stage: TourStage, clear: ClearView): Shot | null {
  for (const wider of WIDER) {
    const focal = Math.max(WIDEST_FOCAL, plan.focal * wider);
    for (const side of OTHER_SIDES) {
      const shot = placeShot(plan, stage, plan.azimuth + side, focal);
      if (fits(shot, stage, clear)) return shot;
    }
    if (focal === WIDEST_FOCAL) break;
  }
  return null;
}

/** The film's lamps come up on the aircraft through the opening shot. */
function comingUp(t: number): number {
  return smoothstep(t, 0.08, 0.5);
}

/**
 * A tour of the aircraft shot as a showroom film is. The first act is lit as a studio: the hall's
 * lamps on, the floor polished, the film's lamps coming up on the aircraft, then the parts of it
 * one by one (the nose, the wing, the windscreen on a long lens, the gear, the side, the fin),
 * each framed on that part, with one lens and one move a shot, cut straight from one to the next.
 * An aircraft with a film of its own (see `tourScripts`) is shot from its `script` instead. The
 * film ends on a slow orbit, in the same light, that comes to rest on the view the pilot takes
 * over from. One light all through: a change of light meant a wait in the dark while the hall was
 * metered again.
 */
export function tourActs(
  stage: TourStage,
  clear: ClearView,
  script?: ShotPlan[],
  finaleS: Seconds = FINALE_S
): TourAct[] {
  const { nose, cockpit, wing, gear, side, fin, whole } = stage.subjects;
  const plans: (ShotPlan | null)[] = [
    {
      subject: nose,
      focal: 32,
      azimuth: -35,
      elevation: -4,
      fill: 0.55,
      third: -1,
      move: { kind: 'push', share: 0.14 },
      durationS: 7,
      rig: comingUp,
    },
    {
      subject: wing,
      focal: 40,
      azimuth: -35,
      elevation: 22,
      fill: 0.7,
      third: 1,
      move: { kind: 'arc', turn: 14 },
      durationS: 6,
    },
    cockpit && {
      subject: cockpit,
      focal: 75,
      azimuth: 22,
      elevation: 6,
      fill: 0.7,
      third: 0,
      move: { kind: 'arc', turn: -8 },
      durationS: 5,
    },
    gear && {
      subject: gear,
      focal: 28,
      azimuth: 65,
      elevation: 0,
      fill: 0.5,
      third: 1,
      move: { kind: 'push', share: 0.16 },
      durationS: 5,
    },
    {
      subject: side,
      focal: 50,
      azimuth: 95,
      elevation: 3,
      fill: 0.8,
      third: 0,
      move: { kind: 'truck', share: -0.25, aimFollows: true },
      durationS: 6,
    },
    {
      subject: fin,
      focal: 45,
      azimuth: 150,
      elevation: 4,
      fill: 0.5,
      third: -1,
      move: { kind: 'rise', share: 0.3 },
      durationS: 6,
    },
  ];
  const written = script?.map((plan, i) => (i === 0 ? { rig: comingUp, ...plan } : plan));
  const studio = (written ?? plans)
    .filter((plan): plan is ShotPlan => plan !== null)
    .map((plan) => shoot(plan, stage, clear))
    .filter((shot): shot is Shot => shot !== null);

  // The orbit round to the view the pilot is handed back, easing to rest on it. It needs no
  // checking: the view it ends on is one the pilot's own camera takes, at the same distance.
  const { target, radius, phi, endTheta, lens } = stage.orbit;
  const finale: Shot = {
    id: 'finale',
    durationS: Math.max(FINALE_S, finaleS),
    at: (t) => {
      const theta = endTheta - ORBIT_SWEEP * (1 - (0.4 * t + 0.6 * smoothstep(t)));
      return {
        position: [
          target[0] + radius * Math.sin(phi) * Math.sin(theta),
          target[1] + radius * Math.cos(phi),
          target[2] + radius * Math.sin(phi) * Math.cos(theta),
        ],
        look: target,
        lens,
        subject: whole.at,
        subjectSize: Math.max(whole.width, whole.height),
        rig: 1,
        parts: null,
      };
    },
  };
  return [{ look: 'studio', shots: [...studio, finale] }];
}

/** Where an act is at: the frame, which shot it is in, and how dark its fades make it (0 to 1). */
export interface TourMoment {
  frame: ShotFrame;
  shot: number;
  dark: number;
}

export function actLength(act: TourAct): Seconds {
  return act.shots.reduce((sum, shot) => sum + shot.durationS, 0);
}

/** How far into its act a shot begins. */
export function shotStart(act: TourAct, shot: number): Seconds {
  return act.shots.slice(0, shot).reduce((sum, each) => sum + each.durationS, 0);
}

/**
 * The act's clock kept in step with the line spoken over the shot, `spokenS` after the line began
 * on the wall clock: the line plays in real time, and slow or stalled frames must not leave the
 * picture behind it, holding the shot on after the line has ended. Never wound back, and never
 * past the shot's end `shotEndS`, so the next shot and its line always play from their start.
 */
export function inStepWithLine(
  elapsedS: Seconds,
  lineFromS: Seconds,
  spokenS: Seconds | null,
  shotEndS: Seconds
): Seconds {
  return spokenS === null ? elapsedS : Math.max(elapsedS, Math.min(lineFromS + spokenS, shotEndS));
}

/**
 * The moment `elapsedS` into an act, or null once it is over. It comes up from black and, when
 * `fadesOut`, goes back to black at its end; between its shots it cuts straight.
 */
export function actAt(act: TourAct, elapsedS: Seconds, fadesOut: boolean): TourMoment | null {
  const length = actLength(act);
  if (elapsedS >= length) return null;
  const fadeIn = 1 - smoothstep(elapsedS / TOUR_FADE_S);
  const fadeOut = fadesOut ? 1 - smoothstep((length - elapsedS) / TOUR_FADE_S) : 0;
  let start = 0;
  for (let i = 0; i < act.shots.length; i++) {
    const shot = act.shots[i];
    if (!shot) continue;
    const into = elapsedS - start;
    if (into < shot.durationS) {
      return {
        frame: shot.at(clamp(into / shot.durationS, 0, 1)),
        shot: i,
        dark: Math.max(fadeIn, fadeOut),
      };
    }
    start += shot.durationS;
  }
  return null;
}
