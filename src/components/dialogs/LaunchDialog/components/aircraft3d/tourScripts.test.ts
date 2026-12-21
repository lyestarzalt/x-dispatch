import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type ClearView, type TourPoint, type TourStage, tourActs } from './cinematicTour';
import {
  TOUR_SCRIPTS,
  VOICE_AIR_S,
  scriptPlans,
  spokenLength,
  tourScriptFor,
  voiceUrl,
} from './tourScripts';

const A330_PATH = 'Aircraft/Laminar Research/Airbus A330-300/A330.acf';
// The A330 parked in the hall: its model space moved so the wheels stand on the floor and the
// aircraft is centred.
const A330_OFFSET: TourPoint = [0, 4.9, -31.85];
const A330_HALL: TourStage = {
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
  halfWidth: 60,
  halfDepth: 75,
  ceiling: 30,
};
const open: ClearView = () => true;

describe('tourScriptFor', () => {
  it('finds the A330 film by its path, whatever the slashes and capitals', () => {
    expect(tourScriptFor(A330_PATH)?.acf[0]).toContain('A330');
    expect(tourScriptFor(A330_PATH.replaceAll('/', '\\').toUpperCase())).not.toBeNull();
  });

  it('gives no film for an aircraft without one, or for a copy in another folder name', () => {
    expect(
      tourScriptFor('Aircraft/Laminar Research/Cessna 172 SP/Cessna_172SP_tundra.acf')
    ).toBeNull();
    expect(tourScriptFor('Aircraft/Other/Airbus A330-300/A330.acf')).toBeNull();
    expect(tourScriptFor('Aircraft/Laminar Research/Airbus A330-300/A330.acf.bak')).toBeNull();
  });

  it('films the seaplane and the Mariner on their floats, and the AI A330 as the A330', () => {
    const shotIds = (acf: string) =>
      tourScriptFor(`Aircraft/Laminar Research/${acf}`)?.shots.map((shot) => shot.id);
    expect(shotIds('Cessna 172 SP/Cessna_172SP_seaplane.acf')).toContain('floats');
    expect(shotIds('Cessna 172 SP/Cessna_172SP_seaplane.acf')).not.toContain('main-gear');
    expect(shotIds('Cessna 172 SP/Cessna_172SP_G1000.acf')).toContain('main-gear');
    expect(shotIds('Robinson R22 Beta II/Robinson R22 Beta II_mariner.acf')).toContain('floats');
    expect(shotIds('Robinson R22 Beta II/Robinson R22 Beta II.acf')).toContain('skids');
    expect(tourScriptFor('Aircraft/Laminar Research/Airbus A330-300/A330_AI.acf')?.voice).toBe(
      'a330'
    );
  });
});

describe('scriptPlans', () => {
  it('moves each subject from the model into the hall', () => {
    const script = tourScriptFor(A330_PATH);
    if (!script) throw new Error('no A330 script');
    const [first] = scriptPlans(script, A330_OFFSET);
    expect(first?.subject.at).toEqual([0, 4.9, 8 - 31.85]);
    expect(first?.subject.width).toBe(script.shots[0]?.subject.width);
  });
});

describe('the A330 film', () => {
  const script = tourScriptFor(A330_PATH);
  if (!script) throw new Error('no A330 script');
  const plans = scriptPlans(script, A330_OFFSET);
  const shots = (tourActs(A330_HALL, open, plans)[0]?.shots ?? []).filter(
    (shot) => shot.id !== 'finale'
  );

  it('shoots every scripted shot, the engines among them, for over a minute in all', () => {
    expect(shots).toHaveLength(script.shots.length);
    expect(script.shots.map((shot) => shot.id)).toEqual(
      expect.arrayContaining(['intake', 'reversers', 'wing'])
    );
    expect(shots.reduce((sum, shot) => sum + shot.durationS, 0)).toBeGreaterThan(60);
  });

  it('runs the reversers out through their shot and leaves the other shots to the pilot', () => {
    const at = script.shots.findIndex((shot) => shot.id === 'reversers');
    const reversers = shots[at];
    expect(reversers?.at(0).parts).toEqual({ reversers: 0 });
    expect(reversers?.at(1).parts).toEqual({ reversers: 1 });
    const half = reversers?.at(0.5).parts?.reversers ?? 0;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
    expect(shots[0]?.at(0.5).parts).toBeNull();
  });

  it('brings the film lamps up through its opening shot', () => {
    expect(shots[0]?.at(0).rig).toBe(0);
    expect(shots[0]?.at(1).rig).toBe(1);
    expect(shots[1]?.at(0).rig).toBe(1);
  });
});

describe('every film', () => {
  it('names each shot once, for its narration line', () => {
    for (const script of TOUR_SCRIPTS) {
      const ids = script.shots.map((shot) => shot.id);
      expect(new Set(ids).size, script.acf[0]).toBe(ids.length);
    }
  });

  it('belongs to one aircraft only', () => {
    const files = TOUR_SCRIPTS.flatMap((script) => script.acf);
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) expect(tourScriptFor(`Aircraft/${file}`)?.acf).toContain(file);
  });
});

describe('narration', () => {
  it('stretches a shot to its line and a breath, never shortens it', () => {
    expect(spokenLength(7, 10)).toBeCloseTo(10 + VOICE_AIR_S);
    expect(spokenLength(7, 3)).toBe(7);
    expect(spokenLength(7, undefined)).toBe(7);
  });

  it('times each A330 shot to its own line and keeps the shot names for playing them', () => {
    const script = tourScriptFor(A330_PATH);
    if (!script) throw new Error('no A330 script');
    const plans = scriptPlans(script, A330_OFFSET, { intake: 10.6 });
    const intake = plans.find((plan) => plan.id === 'intake');
    expect(intake?.durationS).toBeCloseTo(10.6 + VOICE_AIR_S);
    expect(plans.find((plan) => plan.id === 'nose')?.durationS).toBe(7);
    const acts = tourActs(A330_HALL, open, plans, 12);
    expect(acts[0]?.shots.map((shot) => shot.id)).toEqual([
      ...script.shots.map((shot) => shot.id),
      'finale',
    ]);
    expect(acts[0]?.shots.at(-1)).toMatchObject({ id: 'finale', durationS: 12 });
  });

  it('voices every film, a line for each shot and the finale among the app files', () => {
    for (const script of TOUR_SCRIPTS) {
      const voice = script.voice;
      expect(voice, script.acf[0]).toBeDefined();
      if (!voice) continue;
      for (const id of [...script.shots.map((shot) => shot.id), 'finale']) {
        const file = voiceUrl(voice, id).replace('./', 'public/');
        expect(existsSync(file), file).toBe(true);
      }
    }
  });
});
