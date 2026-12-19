import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  aircraftForIcao,
  airframesFor,
  parseSimbriefAircraft,
  parseUserAirframes,
  searchSimbriefAircraft,
} from './aircraft';
import {
  type DispatchDraft,
  EMPTY_DISPATCH_DRAFT,
  draftFromRequest,
  requestFromDraft,
  tidyRoute,
} from './dispatchDraft';
import { buildGenerateForm, validateGenerateRequest } from './generate';

// Five types as SimBrief's /v2/airframes lists them (fields the app reads only).
const AIRCRAFT = parseSimbriefAircraft(
  fs.readFileSync(path.join(__dirname, '__fixtures__/aircraft.json'), 'utf-8')
);
const A320 = aircraftForIcao(AIRCRAFT, 'A320')!;
const C172 = aircraftForIcao(AIRCRAFT, 'C172')!;
const NOW = Date.UTC(2026, 11, 19, 10, 0);
const options = { aircraft: A320, units: 'kgs' as const, nowMs: NOW };

const draft = (change: Partial<DispatchDraft> = {}): DispatchDraft => ({
  ...EMPTY_DISPATCH_DRAFT,
  origin: 'eham',
  destination: 'EGLL',
  aircraftId: 'A320',
  ...change,
});

describe('SimBrief aircraft list', () => {
  it('reads the types, most flown first', () => {
    expect(AIRCRAFT.map((a) => a.id)).toEqual(['A320', 'B738', 'B77W', 'C172', 'BBJ2']);
    expect(A320).toMatchObject({
      icao: 'A320',
      name: 'A320-200',
      maxPassengers: 180,
      mtowKgs: 78000,
      ceilingFt: 39000,
      defaultCruise: 'CI',
      maxCostIndex: 100,
    });
    expect(A320.cruiseProfiles).toContain('LRC');
  });

  it('reads a piston with no cost index', () => {
    expect(C172.maxCostIndex).toBe(0);
    expect(C172.defaultCruise).toBe('2200RPM');
  });

  it('picks the most flown variant of a designator, and a variant by its own id', () => {
    expect(aircraftForIcao(AIRCRAFT, 'b738')?.name).toBe('B737-800');
    expect(aircraftForIcao(AIRCRAFT, 'BBJ2')?.name).toBe('B737 BBJ2');
    expect(aircraftForIcao(AIRCRAFT, 'ZZZZ')).toBeUndefined();
  });

  it('searches by designator, name and engine', () => {
    expect(searchSimbriefAircraft(AIRCRAFT, '738').map((a) => a.id)).toEqual(['B738', 'BBJ2']);
    expect(searchSimbriefAircraft(AIRCRAFT, 'cessna')[0]?.id).toBe('C172');
    expect(searchSimbriefAircraft(AIRCRAFT, '').length).toBe(5);
  });

  it('lists the shared airframes of a type, X-Plane ones first and without the default', () => {
    expect(A320.airframes.map((a) => [a.comments, a.xplane])).toEqual([
      ['ToLiss (X-Plane) - CFM56-5B4 [credit: Rodeo314]', true],
      ['Fenix Simulations (MSFS) - A320 CFM', false],
    ]);
  });

  it("reads the pilot's own airframes, as a list or under a key, and offers them first", () => {
    const mine = {
      airframe_internal_id: '123456_1700000000000',
      airframe_base_type: 'A320',
      airframe_name: 'A320-214',
      airframe_registration: 'PH-XDS',
      airframe_passengers: 174,
      airframe_comments: 'My ToLiss',
    };
    const own = parseUserAirframes(JSON.stringify([mine]));
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({
      id: '123456_1700000000000',
      own: true,
      registration: 'PH-XDS',
    });
    expect(parseUserAirframes(JSON.stringify({ airframes: [mine] }))).toEqual(own);
    expect(parseUserAirframes('{"error":"Unauthorized"}')).toEqual([]);
    expect(airframesFor(A320, own).map((a) => a.id)[0]).toBe('123456_1700000000000');
    expect(airframesFor(C172, own).some((a) => a.own)).toBe(false);
  });

  it('is empty for anything that is not the list', () => {
    expect(parseSimbriefAircraft('{"error":"x"}')).toEqual([]);
    expect(parseSimbriefAircraft(null)).toEqual([]);
  });
});

describe('requestFromDraft', () => {
  it('sends only the two airports and the type when nothing else is filled in', () => {
    const result = requestFromDraft(draft(), options);
    expect(result).toEqual({
      ok: true,
      request: {
        origin: 'EHAM',
        destination: 'EGLL',
        aircraftType: 'A320',
        route: '',
        cruiseAltitudeFt: null,
        originRunway: undefined,
        destinationRunway: undefined,
        alternate: undefined,
        takeoffTimeMs: null,
        units: 'kgs',
      },
    });
    if (result.ok) {
      expect(buildGenerateForm(result.request)).toEqual({
        orig: 'EHAM',
        dest: 'EGLL',
        type: 'A320',
        units: 'KGS',
      });
    }
  });

  it('reads every field the pilot filled in', () => {
    const result = requestFromDraft(
      draft({
        originRunway: 'rw24',
        destinationRunway: '27L',
        alternate: 'egkk',
        route: ' sugol1s sugol\n ul980  logan ',
        cruiseLevel: 'FL240',
        cruiseProfile: 'CI',
        costIndex: '30',
        departure: '1430',
        passengers: '150',
        cargo: '2500',
      }),
      options
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.request).toMatchObject({
      originRunway: '24',
      destinationRunway: '27L',
      alternate: 'EGKK',
      route: 'SUGOL1S SUGOL UL980 LOGAN',
      cruiseAltitudeFt: 24000,
      cruiseProfile: 'CI',
      costIndex: 30,
      takeoffTimeMs: Date.UTC(2026, 11, 19, 14, 30),
      passengers: 150,
      cargo: 2500,
    });
    expect(validateGenerateRequest(result.request)).toEqual(result.request);
    expect(buildGenerateForm(result.request)).toMatchObject({
      cruisemode: 'CI',
      cruisesub: '30',
      pax: '150',
      cargo: '2500',
      fl: '24000',
      date: '19 Dec 2026 - 14:30',
    });
  });

  it('puts a departure time that has passed on the next day', () => {
    const result = requestFromDraft(draft({ departure: '09:15' }), options);
    expect(result.ok && result.request.takeoffTimeMs).toBe(Date.UTC(2026, 11, 20, 9, 15));
  });

  it('sends the picked airframe as the type and holds the load to its seats', () => {
    const airframe = A320.airframes[0]!;
    const result = requestFromDraft(draft({ airframeId: airframe.id }), { ...options, airframe });
    expect(result.ok && result.request.aircraftType).toBe('323617_1758458370325');
    expect(result.ok && validateGenerateRequest(result.request)).toBeTruthy();
  });

  it('names what is missing', () => {
    expect(requestFromDraft(EMPTY_DISPATCH_DRAFT, { ...options, aircraft: undefined })).toEqual({
      ok: false,
      missing: ['origin', 'destination', 'aircraftId'],
      invalid: [],
    });
  });

  it.each([
    ['a level above the ceiling', { cruiseLevel: '410' }, 'cruiseLevel'],
    ['a level that is not a number', { cruiseLevel: 'high' }, 'cruiseLevel'],
    ['a cost index above the type maximum', { costIndex: '250' }, 'costIndex'],
    ['more passengers than seats', { passengers: '181' }, 'passengers'],
    ['a clock time that does not exist', { departure: '2575' }, 'departure'],
    ['a runway that does not exist', { originRunway: '40' }, 'originRunway'],
    ['a malformed airport', { destination: 'EG LL' }, 'destination'],
    ['a route with odd characters', { route: 'SUGOL & LOGAN' }, 'route'],
    ['cargo that is not a number', { cargo: '2.5t' }, 'cargo'],
  ] as const)('flags %s', (_name, change, field) => {
    expect(requestFromDraft(draft(change), options)).toEqual({
      ok: false,
      missing: [],
      invalid: [field],
    });
  });

  it('drops a cruise profile and cost index left over from another type', () => {
    const result = requestFromDraft(draft({ cruiseProfile: 'M78', costIndex: '30' }), {
      ...options,
      aircraft: C172,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.request.cruiseProfile).toBeUndefined();
      expect(result.request.costIndex).toBeUndefined();
    }
  });
});

describe('draftFromRequest', () => {
  it('fills the form from a planner plan and survives the round trip', () => {
    const filled = draftFromRequest({
      origin: 'EDDM',
      destination: 'EDDH',
      aircraftType: 'A320',
      route: 'INPUD1N INPUD Y102 UPALA',
      cruiseAltitudeFt: 32000,
      originRunway: '26L',
      alternate: 'EDDW',
      takeoffTimeMs: Date.UTC(2026, 11, 19, 14, 5),
      units: 'kgs',
    });
    expect(filled).toMatchObject({
      origin: 'EDDM',
      originRunway: '26L',
      destinationRunway: '',
      cruiseLevel: '320',
      departure: '14:05',
    });
    const back = requestFromDraft(filled, options);
    expect(back.ok && back.request.route).toBe('INPUD1N INPUD Y102 UPALA');
  });
});

describe('tidyRoute', () => {
  it('writes capitals on one line', () => {
    expect(tidyRoute('  sugol\tul980\n\nlogan ')).toBe('SUGOL UL980 LOGAN');
  });
});
