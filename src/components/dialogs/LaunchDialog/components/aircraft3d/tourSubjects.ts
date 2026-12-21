import { type BufferGeometry, Mesh, type Object3D, Raycaster, Vector3 } from 'three';
import type { AircraftModel } from '@/types/aircraftModel';
import type { Meters } from '@/types/units';
import type { ClearView, TourPoint, TourSubject, TourSubjects } from './cinematicTour';

/** Where the fuselage is measured across: a third of the way back from the nose, ahead of the wing. */
const SECTION_SHARE = 0.3;
/** The fin's top is looked for this far forward from the tail, as a share of the length... */
const FIN_REACH = 0.35;
/** ...and this close to the centre line, which leaves out the tailplane's tips. */
const FIN_HALF_WIDTH: Meters = 0.6;
/** How many rays look down across the wing for its chord. */
const CHORD_PROBES = 9;
/** The wing is filmed at this share of the way out to its tip. */
const WING_STATION = 0.55;
/** A gear part this far off the centre line is a main gear's. */
const MAIN_GEAR_OFF_CENTRE: Meters = 0.5;

/**
 * The parts of the parked aircraft a tour films, found on the aircraft itself: rays through its
 * skin give the fuselage's height and depth, the nose, the wing's chord and the top of the fin;
 * the eye point, the left wingtip's red lamp and the gear's moving parts come from the model.
 * `skin` is the aircraft as it stands in the hall, `offset` takes the model's own space there.
 */
export function findTourSubjects(
  skin: Object3D,
  model: AircraftModel,
  offset: TourPoint
): TourSubjects {
  skin.updateWorldMatrix(true, true);
  const rays = new Raycaster();
  const from = new Vector3();
  const way = new Vector3();
  /** Where a ray first meets the skin, or null. */
  const first = (origin: TourPoint, direction: TourPoint): Vector3 | null => {
    rays.set(from.set(...origin), way.set(...direction).normalize());
    return rays.intersectObject(skin, true)[0]?.point ?? null;
  };
  const world = ([x, y, z]: [Meters, Meters, Meters]): TourPoint => [
    x + offset[0],
    y + offset[1],
    z + offset[2],
  ];
  const [minX, minY, minZ] = world(model.boundsMin);
  const [maxX, maxY, maxZ] = world(model.boundsMax);
  const length = maxZ - minZ;
  const height = maxY - minY;
  const span = maxX - minX;

  // The fuselage's top and belly a third of the way back.
  const sectionZ = minZ + SECTION_SHARE * length;
  const top = first([0, maxY + 1, sectionZ], [0, -1, 0])?.y ?? 0.6 * height;
  const belly = first([0, minY - 1, sectionZ], [0, 1, 0])?.y ?? 0.2 * height;
  const depth = Math.max(top - belly, 0.1 * height);
  const middle = (top + belly) / 2;

  const noseZ = first([0, middle, minZ - 1], [0, 0, 1])?.z ?? minZ;
  const nose: TourSubject = {
    at: [0, middle, noseZ + 0.15 * length],
    width: Math.max(0.35 * length, 2 * depth),
    height: 1.6 * depth,
  };

  const eye = model.pilotEye ? world(model.pilotEye) : null;
  const cockpit: TourSubject | null = eye && {
    at: [0, eye[1], eye[2]],
    width: Math.max(1.3 * depth, 1.5),
    height: Math.max(0.8 * depth, 1),
  };

  // The wing a little over halfway out, measured across its chord: the left one, whose tip
  // carries the red lamp.
  const redTip = model.lights
    .filter((lamp) => lamp.kind === 'navigation' && lamp.position[0] < 0)
    .filter((lamp) => lamp.color[0] > lamp.color[1])
    .sort((a, b) => a.position[0] - b.position[0])[0];
  const tip = redTip ? world(redTip.position) : ([minX, middle, minZ + 0.5 * length] as TourPoint);
  const stationX = WING_STATION * tip[0];
  const chord: Vector3[] = [];
  for (let i = 0; i < CHORD_PROBES; i++) {
    const z = tip[2] - 0.25 * length + (0.35 * length * i) / (CHORD_PROBES - 1);
    const hit = first([stationX, maxY + 1, z], [0, -1, 0]);
    if (hit && Math.abs(hit.y - tip[1]) < 0.25 * height) chord.push(hit.clone());
  }
  const chordMiddle = (pick: (hit: Vector3) => number, otherwise: number) =>
    chord.length > 0 ? chord.reduce((sum, hit) => sum + pick(hit), 0) / chord.length : otherwise;
  const wing: TourSubject = {
    at: [stationX, chordMiddle((hit) => hit.y, tip[1]), chordMiddle((hit) => hit.z, tip[2])],
    width: Math.max(0.8 * Math.abs(tip[0]), 1),
    height: Math.max(0.15 * height, 1),
  };

  // The right main gear: where its moving parts are hung, out from the centre line.
  const hung = (model.moving ?? [])
    .filter((part) => part.controls.includes('gear'))
    .map((part) => world([part.frame[12] ?? 0, part.frame[13] ?? 0, part.frame[14] ?? 0]))
    .filter(([x]) => x > MAIN_GEAR_OFF_CENTRE);
  const mean = (axis: 0 | 1 | 2) => hung.reduce((sum, at) => sum + at[axis], 0) / hung.length;
  const gear: TourSubject | null =
    hung.length > 0
      ? {
          at: [mean(0), mean(1) / 2, mean(2)],
          width: Math.max(1.2 * mean(1), 1.5),
          height: Math.max(1.1 * mean(1), 1),
        }
      : null;

  const side: TourSubject = {
    at: [0, middle, minZ + SECTION_SHARE * length],
    width: 0.35 * length,
    height: 1.5 * depth,
  };

  // The fin: its top is the skin's highest point over the tail, read off the skin itself, since
  // a ray straight down slips past a fin only a few centimetres thick. Filmed from its root above
  // the fuselage to the top, the part a livery paints.
  const finTop = new Vector3(0, maxY, maxZ - 0.1 * length);
  let finFound = false;
  const corner = new Vector3();
  skin.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const positions = (part.geometry as BufferGeometry).getAttribute('position');
    if (!positions) return;
    for (let i = 0; i < positions.count; i++) {
      corner.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
      const overTail = corner.z > maxZ - FIN_REACH * length && Math.abs(corner.x) < FIN_HALF_WIDTH;
      if (overTail && (!finFound || corner.y > finTop.y)) {
        finTop.copy(corner);
        finFound = true;
      }
    }
  });
  const finHeight = Math.max(finTop.y - top, 0.2 * height);
  const fin: TourSubject = {
    at: [0, top + 0.62 * finHeight, finTop.z],
    width: Math.max(1.4 * finHeight, 0.12 * length),
    height: 0.7 * finHeight,
  };

  const whole: TourSubject = {
    at: [0, height / 2, (minZ + maxZ) / 2],
    width: Math.max(length, span),
    height,
  };
  return { nose, cockpit, wing, gear, side, fin, whole };
}

/**
 * Whether the camera sees a point past the aircraft's skin: a ray from the camera to it meets
 * nothing short of the last `near` metres, which are the subject's own surface.
 */
export function clearViewPast(skin: Object3D): ClearView {
  skin.updateWorldMatrix(true, true);
  const rays = new Raycaster();
  const from = new Vector3();
  const to = new Vector3();
  return (camera, subject, near) => {
    from.set(...camera);
    to.set(...subject).sub(from);
    const distance = to.length();
    if (distance <= near) return true;
    rays.set(from, to.normalize());
    rays.far = distance - near;
    return rays.intersectObject(skin, true).length === 0;
  };
}
