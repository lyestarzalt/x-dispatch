import { normalizeRunwayName } from '@/lib/flightplan/builder/runways';
import { nextClockTime, parseClockTime } from '@/lib/flightplan/departureTime';
import { isValidICAO } from '@/lib/utils/validation';
import type { Milliseconds } from '@/types/units';
import type { SimbriefAircraft, SimbriefAirframe } from './aircraft';
import {
  DISPATCH_OPTION_KEYS,
  DISPATCH_OPTION_PATTERNS,
  type DispatchOption,
  type DispatchOptions,
} from './dispatchOptions';
import type { GenerateOfpRequest } from './generate';

/**
 * The SimBrief dispatch form as the pilot types it: every field is text, and an empty field
 * means "SimBrief decides" (runway by wind, optimum level, its own route, departure in 30
 * minutes, a random load). `requestFromDraft` turns it into the request, or says which
 * fields stop it.
 */
export interface DispatchDraft {
  origin: string;
  originRunway: string;
  destination: string;
  destinationRunway: string;
  alternate: string;
  /** A SimBrief aircraft id from its own list. */
  aircraftId: string;
  /** An airframe of that type (an add-on's, or the pilot's own); empty is the default one. */
  airframeId: string;
  route: string;
  /** Flight level digits, `360`. */
  cruiseLevel: string;
  cruiseProfile: string;
  costIndex: string;
  /** Takeoff on the UTC clock, `1430` or `14:30`. */
  departure: string;
  passengers: string;
  cargo: string;
  /** The optional inputs, by SimBrief's parameter name; a missing one is SimBrief's default. */
  options: DispatchOptions;
}

export const EMPTY_DISPATCH_DRAFT: DispatchDraft = {
  origin: '',
  originRunway: '',
  destination: '',
  destinationRunway: '',
  alternate: '',
  aircraftId: '',
  airframeId: '',
  route: '',
  cruiseLevel: '',
  cruiseProfile: '',
  costIndex: '',
  departure: '',
  passengers: '',
  cargo: '',
  options: {},
};

/** A field of the form, by its draft key or, for an optional input, SimBrief's parameter name. */
export type DispatchField = Exclude<keyof DispatchDraft, 'options'> | DispatchOption;

export type DispatchRequest =
  | { ok: true; request: GenerateOfpRequest }
  /** `missing` are required and empty; `invalid` are filled in but cannot be sent. */
  | { ok: false; missing: DispatchField[]; invalid: DispatchField[] };

/** The route as SimBrief takes it: capitals, single spaces, no line breaks. */
export function tidyRoute(route: string): string {
  return route.toUpperCase().replace(/\s+/g, ' ').trim();
}

const wholeNumber = (value: string): number | null =>
  /^\d{1,7}$/.test(value.trim()) ? Number(value.trim()) : null;

/**
 * The request for a draft. `aircraft` is the picked type from SimBrief's list (its ceiling,
 * seats and cost index range bound what can be sent); `nowMs` places the departure clock
 * time on its next occurrence.
 */
export function requestFromDraft(
  draft: DispatchDraft,
  context: {
    aircraft: SimbriefAircraft | undefined;
    /** The picked airframe of that type, when it is not the default. */
    airframe?: SimbriefAirframe;
    units: GenerateOfpRequest['units'];
    nowMs: Milliseconds;
  }
): DispatchRequest {
  const { aircraft, airframe } = context;
  const seats = airframe?.maxPassengers || aircraft?.maxPassengers || 0;
  const missing: DispatchField[] = [];
  const invalid: DispatchField[] = [];
  const airport = (field: 'origin' | 'destination' | 'alternate', required: boolean) => {
    const value = draft[field].trim().toUpperCase();
    if (!value) {
      if (required) missing.push(field);
      return undefined;
    }
    if (!isValidICAO(value)) invalid.push(field);
    return value;
  };
  const runway = (field: 'originRunway' | 'destinationRunway') => {
    if (!draft[field].trim()) return undefined;
    const name = normalizeRunwayName(draft[field]);
    if (!name) invalid.push(field);
    return name;
  };

  const origin = airport('origin', true);
  const destination = airport('destination', true);
  const alternate = airport('alternate', false);
  const originRunway = runway('originRunway');
  const destinationRunway = runway('destinationRunway');
  if (!aircraft) missing.push('aircraftId');

  const route = tidyRoute(draft.route);
  if (!/^[A-Z0-9/ .-]{0,3000}$/.test(route)) invalid.push('route');

  let cruiseAltitudeFt: number | null = null;
  if (draft.cruiseLevel.trim()) {
    const level = wholeNumber(draft.cruiseLevel.replace(/^FL/i, ''));
    const feet = level === null ? null : level * 100;
    if (
      feet === null ||
      feet <= 0 ||
      (aircraft && aircraft.ceilingFt > 0 && feet > aircraft.ceilingFt)
    ) {
      invalid.push('cruiseLevel');
    } else {
      cruiseAltitudeFt = feet;
    }
  }

  // The profile only counts when the picked type has it; another type's leftover is dropped.
  const cruiseProfile =
    aircraft && aircraft.cruiseProfiles.includes(draft.cruiseProfile) ? draft.cruiseProfile : '';
  let costIndex: number | undefined;
  if ((cruiseProfile || aircraft?.defaultCruise) === 'CI' && draft.costIndex.trim()) {
    const value = wholeNumber(draft.costIndex);
    if (
      value === null ||
      (aircraft && aircraft.maxCostIndex > 0 && value > aircraft.maxCostIndex)
    ) {
      invalid.push('costIndex');
    } else {
      costIndex = value;
    }
  }

  let takeoffTimeMs: Milliseconds | null = null;
  if (draft.departure.trim()) {
    const clock = parseClockTime(draft.departure);
    if (!clock) invalid.push('departure');
    else takeoffTimeMs = nextClockTime(context.nowMs, 'UTC', clock.hours, clock.minutes);
  }

  let passengers: number | undefined;
  if (draft.passengers.trim()) {
    const value = wholeNumber(draft.passengers);
    if (value === null || (seats > 0 && value > seats)) {
      invalid.push('passengers');
    } else {
      passengers = value;
    }
  }
  let cargo: number | undefined;
  if (draft.cargo.trim()) {
    const value = wholeNumber(draft.cargo);
    if (value === null) invalid.push('cargo');
    else cargo = value;
  }

  const options: DispatchOptions = {};
  for (const key of DISPATCH_OPTION_KEYS) {
    const value = (draft.options[key] ?? '').trim();
    if (!value) continue;
    // A profile of another type is a leftover, dropped like the cruise profile.
    if (key === 'climb' && !aircraft?.climbProfiles.includes(value)) continue;
    if (key === 'descent' && !aircraft?.descentProfiles.includes(value)) continue;
    if (DISPATCH_OPTION_PATTERNS[key].test(value)) options[key] = value;
    else invalid.push(key);
  }

  if (missing.length > 0 || invalid.length > 0 || !origin || !destination || !aircraft) {
    return { ok: false, missing, invalid };
  }
  return {
    ok: true,
    request: {
      origin,
      destination,
      aircraftType: airframe?.id ?? aircraft.id,
      route,
      cruiseAltitudeFt,
      originRunway,
      destinationRunway,
      alternate,
      takeoffTimeMs,
      units: context.units,
      ...(cruiseProfile && { cruiseProfile }),
      ...(costIndex !== undefined && { costIndex }),
      ...(passengers !== undefined && { passengers }),
      ...(cargo !== undefined && { cargo }),
      ...(Object.keys(options).length > 0 && { options }),
    },
  };
}

/**
 * The draft a plan from the planner fills in. The aircraft is left to the form, which looks
 * the planner's type up in SimBrief's list.
 */
export function draftFromRequest(request: GenerateOfpRequest): DispatchDraft {
  const clock = request.takeoffTimeMs === null ? null : new Date(request.takeoffTimeMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    ...EMPTY_DISPATCH_DRAFT,
    origin: request.origin,
    originRunway: request.originRunway ?? '',
    destination: request.destination,
    destinationRunway: request.destinationRunway ?? '',
    alternate: request.alternate ?? '',
    aircraftId: request.aircraftType,
    route: request.route,
    cruiseLevel:
      request.cruiseAltitudeFt === null ? '' : String(Math.round(request.cruiseAltitudeFt / 100)),
    departure: clock ? `${pad(clock.getUTCHours())}:${pad(clock.getUTCMinutes())}` : '',
    options: { ...request.options },
  };
}
