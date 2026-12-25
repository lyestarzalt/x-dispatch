import { describe, expect, it } from 'vitest';
import {
  type ClearView,
  FILM_ASPECT,
  FILM_SUBTITLE_PX,
  type ShotFrame,
  TOUR_FADE_S,
  type TourStage,
  actAt,
  actLength,
  filmBarPx,
  filmSet,
  inStepWithLine,
  shotStart,
  tourActs,
} from './cinematicTour';

// Laminar's Cessna 172 SP and Airbus A330-300 as the preview places them: parts measured off the
// models in the hall, the orbit ending on the opening view.
const C172: TourStage = {
  subjects: {
    nose: { at: [0, 1.2, -3.15], width: 2.5, height: 1.6 },
    cockpit: { at: [0, 1.6, -1.4], width: 1.6, height: 1.2 },
    wing: { at: [-3, 2.1, -0.5], width: 4.1, height: 1 },
    gear: null,
    side: { at: [0, 1.3, -1.6], width: 4.6, height: 2 },
    fin: { at: [0, 2, 3.6], width: 2.2, height: 1.8 },
    whole: { at: [0, 1.35, 0], width: 11, height: 2.7 },
  },
  aspect: 1.6,
  orbit: { target: [0, 0.81, 0], radius: 13, phi: 1.5, endTheta: Math.PI - 0.61, lens: 30 },
  halfWidth: 40,
  halfDepth: 42,
  ceiling: 10,
};
const A330: TourStage = {
  subjects: {
    nose: { at: [0, 4.5, -24], width: 19, height: 7 },
    cockpit: { at: [0, 6, -27.5], width: 7, height: 4 },
    wing: { at: [-16.5, 6, 2], width: 22, height: 4 },
    gear: { at: [5, 2.5, 3], width: 4, height: 4.5 },
    side: { at: [0, 4.5, -12], width: 20, height: 7 },
    fin: { at: [0, 13, 27], width: 12, height: 9 },
    whole: { at: [0, 8.5, 0], width: 63.7, height: 17 },
  },
  aspect: 1.6,
  orbit: { target: [0, 5.1, 0], radius: 41, phi: 1.6, endTheta: Math.PI - 0.61, lens: 42 },
  halfWidth: 45,
  halfDepth: 50,
  ceiling: 22,
};
const open: ClearView = () => true;
const MOMENTS = Array.from({ length: 11 }, (_, i) => i / 10);

function studioShots(stage: TourStage, clear = open) {
  return (tourActs(stage, clear)[0]?.shots ?? []).filter((shot) => shot.id !== 'finale');
}

type Triple = [number, number, number];
const minus = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where the subject lands in the film's frame: -1 to 1 across and up, edge to edge. */
function inFrame(frame: ShotFrame, aspect: number): [number, number] {
  const forward = minus(frame.look, frame.position);
  const f = forward.map((v) => v / Math.hypot(...forward)) as Triple;
  const level = Math.hypot(f[0], f[2]);
  const right: Triple = [-f[2] / level, 0, f[0] / level];
  const up: Triple = [
    right[1] * f[2] - right[2] * f[1],
    right[2] * f[0] - right[0] * f[2],
    right[0] * f[1] - right[1] * f[0],
  ];
  const seen = minus(frame.subject, frame.position);
  const depth = dot(seen, f);
  const tanAcross = Math.tan((frame.lens * Math.PI) / 360) * aspect;
  return [dot(seen, right) / depth / tanAcross, dot(seen, up) / depth / (tanAcross / FILM_ASPECT)];
}

describe('inStepWithLine', () => {
  it('moves the picture on to where the voice is when the frames fall behind', () => {
    // A shot from 7 s to 15 s, its line 4 s in, the picture only 2 s in: the picture catches up.
    expect(inStepWithLine(9, 7, 4, 15)).toBe(11);
  });

  it('never winds the picture back, and runs on its own clock with no line', () => {
    expect(inStepWithLine(12, 7, 4, 15)).toBe(12);
    expect(inStepWithLine(9, 7, null, 15)).toBe(9);
  });

  it('stops at the end of the shot after a long stall, so the next shot plays in full', () => {
    expect(inStepWithLine(9, 7, 14, 15)).toBe(15);
  });
});

describe('shotStart', () => {
  it('starts each shot where the ones before it end', () => {
    const shot = (durationS: number) => ({ id: 'x', durationS, at: () => ({}) as ShotFrame });
    const act = { look: 'studio' as const, shots: [shot(7), shot(5), shot(9)] };
    expect(shotStart(act, 0)).toBe(0);
    expect(shotStart(act, 2)).toBe(12);
  });
});

describe('filmSet', () => {
  const shut = { doorOpen: false, aircraftLights: true };

  it('opens the door and darkens the aircraft for the film, whatever the pilot set', () => {
    expect(filmSet(shut, true)).toEqual({ doorOpen: true, aircraftLights: false });
  });

  it("gives the pilot's own set back once the film is over", () => {
    expect(filmSet(shut, false)).toEqual(shut);
  });
});

describe('tourActs', () => {
  it('films the parts in a studio act, the cockpit and the gear only where they are known', () => {
    expect(studioShots(C172)).toHaveLength(5);
    expect(studioShots({ ...C172, subjects: { ...C172.subjects, cockpit: null } })).toHaveLength(4);
    expect(studioShots(A330)).toHaveLength(6);
  });

  it('keeps the camera inside the walls, under the roof and above the floor all through', () => {
    for (const stage of [C172, A330]) {
      for (const shot of studioShots(stage)) {
        for (const t of MOMENTS) {
          const [x, y, z] = shot.at(t).position;
          expect(Math.abs(x)).toBeLessThanOrEqual(stage.halfWidth);
          expect(Math.abs(z)).toBeLessThanOrEqual(stage.halfDepth);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(stage.ceiling);
        }
      }
    }
  });

  it('never zooms within a shot', () => {
    for (const shot of studioShots(A330)) {
      const lens = shot.at(0).lens;
      for (const t of MOMENTS) expect(shot.at(t).lens).toBe(lens);
    }
  });

  it('keeps each subject inside the film frame from the first moment of its shot to the last', () => {
    for (const stage of [C172, A330]) {
      for (const shot of studioShots(stage)) {
        for (const t of MOMENTS) {
          const [across, up] = inFrame(shot.at(t), stage.aspect);
          expect(Math.abs(across)).toBeLessThan(1);
          expect(Math.abs(up)).toBeLessThan(1);
        }
      }
    }
  });

  it('puts the nose on a third, not dead centre', () => {
    const [nose] = studioShots(C172);
    const [across] = inFrame(nose!.at(0.5), C172.aspect);
    expect(Math.abs(across)).toBeCloseTo(1 / 3, 1);
  });

  it('moves round what is in the way rather than through it', () => {
    // Everything more than 3 m left of the centre line is hidden by something.
    const leftBlocked: ClearView = (from) => from[0] > -3;
    const [roomy] = studioShots(C172);
    const [moved] = studioShots(C172, leftBlocked);
    for (const t of MOMENTS) expect(moved!.at(t).position[0]).toBeGreaterThan(-3);
    // The same lens, from another side.
    expect(moved!.at(0).lens).toBe(roomy!.at(0).lens);
  });

  it('takes a wider lens from closer in where the wall is near, never a camera in the wall', () => {
    const [roomy] = studioShots(C172);
    // Close walls ahead and to the side: no other angle with the same lens fits.
    const [cramped] = studioShots({ ...C172, halfDepth: 7.5, halfWidth: 3.5 });
    expect(cramped!.at(0).lens).toBeGreaterThan(roomy!.at(0).lens);
    for (const t of MOMENTS) {
      expect(Math.abs(cramped!.at(t).position[0])).toBeLessThanOrEqual(3.5);
      expect(Math.abs(cramped!.at(t).position[2])).toBeLessThanOrEqual(7.5);
    }
  });

  it('drops a shot that fits nowhere and still ends on the orbit', () => {
    const acts = tourActs(C172, () => false);
    expect(acts.map((act) => act.shots.map((shot) => shot.id))).toEqual([['finale']]);
  });

  it('films the closing orbit in the same light, with no change of light to wait for', () => {
    const acts = tourActs(C172, open);
    expect(acts).toHaveLength(1);
    expect(acts[0]!.shots.at(-1)!.id).toBe('finale');
    const [opening] = acts[0]!.shots;
    expect(opening!.at(0).rig).toBe(0);
    expect(opening!.at(1).rig).toBe(1);
    expect(acts[0]!.shots.at(-1)!.at(1).rig).toBe(1);
  });

  it('ends exactly where the pilot takes the camera back', () => {
    const last = tourActs(C172, open).at(-1)!.shots.at(-1)!.at(1);
    const { target, radius, phi, endTheta, lens } = C172.orbit;
    expect(last.position[0]).toBeCloseTo(target[0] + radius * Math.sin(phi) * Math.sin(endTheta));
    expect(last.position[1]).toBeCloseTo(target[1] + radius * Math.cos(phi));
    expect(last.position[2]).toBeCloseTo(target[2] + radius * Math.sin(phi) * Math.cos(endTheta));
    expect(last.lens).toBe(lens);
  });
});

describe('actAt', () => {
  const [studio] = tourActs(C172, open);

  it('comes up from black and cuts straight from one shot to the next', () => {
    expect(actAt(studio!, 0, true)?.dark).toBe(1);
    expect(actAt(studio!, TOUR_FADE_S, true)?.dark).toBe(0);
    const cut = studio!.shots[0]!.durationS;
    expect(actAt(studio!, cut - 0.01, true)?.shot).toBe(0);
    expect(actAt(studio!, cut - 0.01, true)?.dark).toBe(0);
    expect(actAt(studio!, cut + 0.01, true)?.shot).toBe(1);
    expect(actAt(studio!, cut + 0.01, true)?.dark).toBe(0);
  });

  it('goes dark at its end only when another act follows', () => {
    const end = actLength(studio!) - 0.01;
    expect(actAt(studio!, end, true)?.dark).toBeGreaterThan(0.9);
    expect(actAt(studio!, end, false)?.dark).toBe(0);
    expect(actAt(studio!, actLength(studio!), true)).toBeNull();
  });
});

describe('filmBarPx', () => {
  it('crops a tall frame to the film, a bar above and below', () => {
    expect(filmBarPx(1200, 800)).toBeCloseTo((800 - 1200 / FILM_ASPECT) / 2, 6);
  });

  it('keeps a bar tall enough for a line of subtitle in a frame as wide as the film or wider', () => {
    // The preview beside the aircraft list (1000 by 450) and a ultrawide window (3440 by 1300).
    expect(filmBarPx(1000, 450)).toBe(FILM_SUBTITLE_PX);
    expect(filmBarPx(3440, 1300)).toBe(FILM_SUBTITLE_PX);
  });
});
