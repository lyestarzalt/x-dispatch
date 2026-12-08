/**
 * The aircraft a plan is flown with: picked in the planner, else the one loaded in X-Plane,
 * else the one chosen in Flight setup. Its ICAO type finds its performance profile.
 */
import { getEngineType } from '@/components/dialogs/LaunchDialog/types';
import type { FuelPolicy } from '@/lib/flightplan/builder/geometry';
import { planningClass } from '@/lib/flightplan/builder/planningClass';
import type { Aircraft } from '@/types/aircraft';
import type { RangeRingCategory } from '@/types/layers';
import type { Minutes, Pounds, PoundsPerHour } from '@/types/units';
import type { AircraftCategory } from '@/types/xplane';
import { BUILTIN_PROFILES, builtinProfile } from './builtin';
import type { AircraftPerformance, FuelType } from './types';

export interface PlanAircraft {
  /** ICAO type designator, upper case. */
  icao: string;
  name: string;
  /** The `.acf` tank size; null when the aircraft is not installed. */
  usableFuelLbs: Pounds | null;
  /** The planning class: cruise suggestion, alternate distance, random route range. */
  cls: RangeRingCategory;
}

export interface AircraftChoice extends PlanAircraft {
  installed: boolean;
  hasProfile: boolean;
}

export type AircraftOrigin = 'plan' | 'sim' | 'setup';

export interface ResolvedAircraft {
  icao: string;
  name: string;
  usableFuelLbs: Pounds | null;
  origin: AircraftOrigin;
}

/**
 * The class of an installed aircraft: a type with a built-in profile is an airliner, then
 * the engine type of the `.acf` (a turbine turning propellers is a turboprop), then
 * whether it has propellers at all.
 */
export function classOfAircraft(aircraft: Aircraft): RangeRingCategory {
  if (builtinProfile(aircraft.icao)) return 'jet';
  if (aircraft.isHelicopter) return 'prop';
  const engine = aircraft.engineType ?? '';
  if (engine.startsWith('JET')) return 'jet';
  if (engine.startsWith('TRB')) return aircraft.propCount > 0 ? 'turboprop' : 'jet';
  if (engine.startsWith('RCP')) return 'prop';
  return getEngineType(aircraft);
}

/** The fuel a class burns: pistons take avgas, turbines Jet A. */
export function fuelTypeOfClass(cls: RangeRingCategory): FuelType {
  return cls === 'prop' ? 'avgas' : 'jet';
}

function choiceOf(aircraft: Aircraft): AircraftChoice {
  return {
    icao: aircraft.icao.trim().toUpperCase(),
    name: aircraft.name,
    usableFuelLbs: aircraft.maxFuel > 0 ? aircraft.maxFuel : null,
    cls: classOfAircraft(aircraft),
    installed: true,
    hasProfile: builtinProfile(aircraft.icao) !== undefined,
  };
}

/**
 * What the planner offers: every installed aircraft with an ICAO type, once per type, then
 * every built-in profile type that is not installed. Each list is sorted by name.
 */
export function aircraftChoices(installed: Aircraft[]): AircraftChoice[] {
  const byType = new Map<string, AircraftChoice>();
  for (const aircraft of [...installed].sort((a, b) => a.name.localeCompare(b.name))) {
    const icao = aircraft.icao.trim().toUpperCase();
    if (icao && !byType.has(icao)) byType.set(icao, choiceOf(aircraft));
  }
  const profiles: AircraftChoice[] = Object.entries(BUILTIN_PROFILES)
    .filter(([icao]) => !byType.has(icao))
    .map(([icao, entry]): AircraftChoice => ({
      icao,
      name: entry.profile.name,
      usableFuelLbs: null,
      cls: 'jet',
      installed: false,
      hasProfile: true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...byType.values(), ...profiles];
}

/** Choices whose type or name holds the query, type matches first. */
export function filterAircraftChoices(
  choices: AircraftChoice[],
  rawQuery: string
): AircraftChoice[] {
  const query = rawQuery.trim().toUpperCase();
  if (!query) return choices;
  const rank = (c: AircraftChoice) =>
    c.icao === query ? 0 : c.icao.startsWith(query) ? 1 : c.icao.includes(query) ? 2 : 3;
  return choices
    .filter((c) => c.icao.includes(query) || c.name.toUpperCase().includes(query))
    .sort((a, b) => rank(a) - rank(b));
}

/** The planner's pick, else the aircraft X-Plane has loaded, else the Flight setup one. */
export function resolvePlanAircraft(
  picked: PlanAircraft | null,
  simIcao: string | null | undefined,
  setup: Pick<Aircraft, 'icao' | 'name' | 'maxFuel'> | null | undefined
): ResolvedAircraft | null {
  if (picked) return { ...picked, origin: 'plan' };
  const setupIcao = setup?.icao.trim().toUpperCase() ?? '';
  const sim = simIcao?.trim().toUpperCase() ?? '';
  // The Flight setup aircraft is the one X-Plane loads, so its name and tanks apply to the
  // sim type when they match.
  const setupFuel = setup && setup.maxFuel > 0 ? setup.maxFuel : null;
  if (sim) {
    const same = sim === setupIcao;
    return {
      icao: sim,
      name: same ? setup!.name : (builtinProfile(sim)?.profile.name ?? sim),
      usableFuelLbs: same ? setupFuel : null,
      origin: 'sim',
    };
  }
  if (setup && setupIcao) {
    return { icao: setupIcao, name: setup.name, usableFuelLbs: setupFuel, origin: 'setup' };
  }
  return null;
}

/**
 * The class of the aircraft the plan follows (X-Plane's or Flight setup's): an airliner with a
 * built-in profile is a jet, the Flight setup aircraft goes by its `.acf`, anything else by the
 * category X-Plane reports.
 */
export function planningClassOf(
  aircraft: ResolvedAircraft | null,
  setup: Aircraft | null | undefined,
  simCategory: AircraftCategory | null | undefined
): RangeRingCategory {
  if (aircraft && builtinProfile(aircraft.icao)) return 'jet';
  if (aircraft && setup && setup.icao.trim().toUpperCase() === aircraft.icao) {
    return classOfAircraft(setup);
  }
  return planningClass(simCategory);
}

export interface PlanningPolicy extends FuelPolicy {
  /** Ground idle before takeoff. */
  taxiMinutes: Minutes;
}

/**
 * A profile with the pilot's fuel policy in pounds: contingency as set, the reserve flown at
 * the cruise flow, the taxi at ground idle when the idle flow is known (built-in profiles),
 * else the profile's own taxi fuel; and the aircraft's own tanks when they are known.
 */
export function withPlanningPolicy(
  profile: AircraftPerformance,
  idleFuelFlowLbsPerHour: PoundsPerHour | null,
  policy: PlanningPolicy,
  usableFuelLbs: Pounds | null
): AircraftPerformance {
  return {
    ...profile,
    usableFuelLbs: usableFuelLbs ?? profile.usableFuelLbs,
    contingencyPercent: policy.contingencyPercent,
    reserveFuelLbs: ((profile.cruise.fuelFlowLbsPerHour * policy.reserveMinutes) / 60) as Pounds,
    taxiFuelLbs:
      idleFuelFlowLbsPerHour === null
        ? profile.taxiFuelLbs
        : (((idleFuelFlowLbsPerHour * policy.taxiMinutes) / 60) as Pounds),
  };
}
