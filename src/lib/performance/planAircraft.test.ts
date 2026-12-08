import { describe, expect, it } from 'vitest';
import type { Aircraft } from '@/types/aircraft';
import { builtinProfile } from './builtin';
import {
  aircraftChoices,
  classOfAircraft,
  filterAircraftChoices,
  planningClassOf,
  resolvePlanAircraft,
  withPlanningPolicy,
} from './planAircraft';

function aircraft(over: Partial<Aircraft>): Aircraft {
  return {
    name: 'Aircraft',
    icao: '',
    maxFuel: 0,
    isHelicopter: false,
    propCount: 0,
    ...over,
  } as Aircraft;
}

const B738 = aircraft({ name: 'Boeing 737-800', icao: 'B738', maxFuel: 46063 });
const C172 = aircraft({ name: 'Cessna 172 SP', icao: 'C172', maxFuel: 318, propCount: 1 });
const C172_FLOATS = aircraft({ name: 'Cessna 172 SP Seaplane', icao: 'C172', propCount: 1 });
const R22 = aircraft({ name: 'Robinson R22', icao: 'R22', isHelicopter: true });
const C750 = aircraft({ name: 'Citation X', icao: 'C750' });
const NO_TYPE = aircraft({ name: 'Glider', icao: '' });

describe('classOfAircraft', () => {
  it('puts profile types with the jets, helicopters and props with the props', () => {
    expect(classOfAircraft(B738)).toBe('jet');
    expect(classOfAircraft(C750)).toBe('jet');
    expect(classOfAircraft(C172)).toBe('prop');
    expect(classOfAircraft(R22)).toBe('prop');
  });

  it('tells a turboprop from a piston by the engine type of the .acf', () => {
    const kingAir = aircraft({ icao: 'BE9L', propCount: 2, engineType: 'TRB_FRE' });
    const baron = aircraft({ icao: 'BE58', propCount: 2, engineType: 'RCP_INJ' });
    const sf50 = aircraft({ icao: 'SF50', propCount: 0, engineType: 'JET_1SPOOL' });
    expect(classOfAircraft(kingAir)).toBe('turboprop');
    expect(classOfAircraft(baron)).toBe('prop');
    expect(classOfAircraft(sf50)).toBe('jet');
    // An aircraft saved before the engine type was read still has its propellers.
    expect(classOfAircraft(aircraft({ icao: 'BE9L', propCount: 2 }))).toBe('prop');
  });
});

describe('aircraftChoices', () => {
  const choices = aircraftChoices([C172_FLOATS, R22, B738, C172, NO_TYPE]);

  it('lists installed types once, then the profile types not installed', () => {
    const installed = choices.filter((c) => c.installed);
    expect(installed.map((c) => c.icao)).toEqual(['B738', 'C172', 'R22']);
    // The first by name stands for its type.
    expect(installed[1]!.name).toBe('Cessna 172 SP');
    expect(installed[0]!).toMatchObject({ hasProfile: true, usableFuelLbs: 46063, cls: 'jet' });
    expect(installed[1]!).toMatchObject({ hasProfile: false, usableFuelLbs: 318, cls: 'prop' });
    const rest = choices.filter((c) => !c.installed);
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((c) => c.hasProfile && c.icao !== 'B738')).toBe(true);
  });

  it('finds by type first, then by name', () => {
    expect(filterAircraftChoices(choices, 'c17')[0]!.icao).toBe('C172');
    expect(filterAircraftChoices(choices, 'robinson').map((c) => c.icao)).toEqual(['R22']);
    expect(filterAircraftChoices(choices, '  ')).toBe(choices);
  });
});

describe('resolvePlanAircraft', () => {
  it('takes the planner pick over everything', () => {
    const picked = { icao: 'A320', name: 'Airbus A320', usableFuelLbs: null, cls: 'jet' as const };
    expect(resolvePlanAircraft(picked, 'B738', B738)).toEqual({ ...picked, origin: 'plan' });
  });

  it('follows X-Plane, with the Flight setup tanks when it is the same type', () => {
    expect(resolvePlanAircraft(null, 'b738', B738)).toEqual({
      icao: 'B738',
      name: 'Boeing 737-800',
      usableFuelLbs: 46063,
      origin: 'sim',
    });
    expect(resolvePlanAircraft(null, 'A320', B738)).toMatchObject({
      icao: 'A320',
      usableFuelLbs: null,
      origin: 'sim',
    });
  });

  it('falls back to the Flight setup aircraft, and to nothing', () => {
    expect(resolvePlanAircraft(null, '', C172)).toMatchObject({ icao: 'C172', origin: 'setup' });
    expect(resolvePlanAircraft(null, null, null)).toBeNull();
    expect(resolvePlanAircraft(null, undefined, NO_TYPE)).toBeNull();
  });
});

describe('planningClassOf', () => {
  const KING_AIR = aircraft({
    name: 'King Air C90',
    icao: 'BE9L',
    propCount: 2,
    engineType: 'TRB_FRE',
  });

  it('takes the class of the aircraft followed, never a fixed one', () => {
    // A B738 loaded in X-Plane is a jet whatever the sim category says.
    expect(planningClassOf(resolvePlanAircraft(null, 'B738', null), null, 'ga')).toBe('jet');
    // The Flight setup aircraft carries its .acf engine type.
    expect(planningClassOf(resolvePlanAircraft(null, null, KING_AIR), KING_AIR, undefined)).toBe(
      'turboprop'
    );
    expect(planningClassOf(resolvePlanAircraft(null, 'BE9L', KING_AIR), KING_AIR, 'ga')).toBe(
      'turboprop'
    );
  });

  it('falls back on the sim category when the type is not the Flight setup one', () => {
    expect(planningClassOf(resolvePlanAircraft(null, 'C172', KING_AIR), KING_AIR, 'ga')).toBe(
      'prop'
    );
    expect(planningClassOf(null, null, undefined)).toBe('jet');
  });
});

describe('withPlanningPolicy', () => {
  const policy = { reserveMinutes: 30, contingencyPercent: 5, taxiMinutes: 12 };

  it('turns the reserve minutes into cruise fuel and the taxi minutes into idle fuel', () => {
    const entry = builtinProfile('B738')!;
    const p = withPlanningPolicy(entry.profile, entry.idleFuelFlowLbsPerHour, policy, 46063);
    expect(p.reserveFuelLbs).toBeCloseTo(entry.profile.cruise.fuelFlowLbsPerHour / 2, 6);
    expect(p.taxiFuelLbs).toBeCloseTo(entry.idleFuelFlowLbsPerHour / 5, 6);
    expect(p.contingencyPercent).toBe(5);
    expect(p.usableFuelLbs).toBe(46063);
    expect(withPlanningPolicy(entry.profile, null, policy, null).usableFuelLbs).toBe(
      entry.profile.usableFuelLbs
    );
  });

  it('keeps the taxi fuel of a profile with no idle flow', () => {
    const own = { ...builtinProfile('A320')!.profile, taxiFuelLbs: 400 };
    expect(withPlanningPolicy(own, null, policy, null).taxiFuelLbs).toBe(400);
  });
});
