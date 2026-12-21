import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import type { AircraftLight, AircraftModel } from '@/types/aircraftModel';
import { clearViewPast, findTourSubjects } from './tourSubjects';

// A box aircraft: a fuselage 10 m long, 2 m deep, its belly 1 m up; a low wing 12 m across; a
// thin fin 2 m tall at the tail. Parked as the preview parks one: middle on the centre line,
// wheels on the floor.
function boxAircraft(): Group {
  const skin = new Group();
  const box = (size: [number, number, number], at: [number, number, number]) => {
    const part = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial());
    part.position.set(...at);
    skin.add(part);
  };
  box([2, 2, 10], [0, 2, 0]);
  box([12, 0.2, 2], [0, 1.5, 0]);
  // A fin 2 cm thick: a ray straight down would slip past it.
  box([0.02, 2, 1.5], [0, 4, 4.2]);
  return skin;
}
const redLamp: AircraftLight = {
  kind: 'navigation',
  position: [-6, 1.6, 0],
  color: [1, 0, 0],
  intensity: 40,
  direction: [-1, 0, 0],
  coneCos: -1,
};
const model = {
  parts: [],
  textures: {},
  triangleCount: 0,
  lights: [redLamp],
  pilotEye: [0, 2.5, -3.5],
  moving: [
    {
      chain: [],
      rest: [],
      frame: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 1, 0.4, 1],
      controls: ['gear'],
    },
  ],
  boundsMin: [-6, 0, -5],
  boundsMax: [6, 5, 5],
} as unknown as AircraftModel;

describe('findTourSubjects', () => {
  const subjects = findTourSubjects(boxAircraft(), model, [0, 0, 0]);

  it('finds the fuselage in its middle and frames the nose on its forward part', () => {
    expect(subjects.nose.at[1]).toBeCloseTo(2);
    expect(subjects.nose.at[2]).toBeCloseTo(-3.5);
    expect(subjects.side.at[1]).toBeCloseTo(2);
  });

  it('films the left wing a little over halfway out, on its chord', () => {
    expect(subjects.wing.at[0]).toBeCloseTo(-3.3);
    expect(subjects.wing.at[1]).toBeCloseTo(1.6);
    expect(Math.abs(subjects.wing.at[2])).toBeLessThan(1);
  });

  it('frames the fin above the fuselage, up to its top', () => {
    const [, y, z] = subjects.fin.at;
    expect(y).toBeGreaterThan(3);
    expect(y + subjects.fin.height / 2).toBeLessThanOrEqual(5);
    expect(z).toBeGreaterThan(3.4);
    expect(z).toBeLessThan(5);
  });

  it('finds the right main gear from its moving parts, and none on a fixed-gear aircraft', () => {
    expect(subjects.gear?.at[0]).toBeCloseTo(2);
    expect(subjects.gear?.at[2]).toBeCloseTo(0.4);
    const fixed = findTourSubjects(boxAircraft(), { ...model, moving: [] }, [0, 0, 0]);
    expect(fixed.gear).toBeNull();
  });

  it('films the cockpit only where the eye point is known', () => {
    expect(subjects.cockpit?.at).toEqual([0, 2.5, -3.5]);
    const noEye = findTourSubjects(boxAircraft(), { ...model, pilotEye: undefined }, [0, 0, 0]);
    expect(noEye.cockpit).toBeNull();
  });
});

describe('clearViewPast', () => {
  const clear = clearViewPast(boxAircraft());

  it('sees the subject when only its own surface is in the way', () => {
    expect(clear([0, 2, -20], [0, 2, -3.5], 2)).toBe(true);
  });

  it('does not see through the wing', () => {
    expect(clear([-4, 0.5, 0], [-4, 3, 0], 0.1)).toBe(false);
  });
});
