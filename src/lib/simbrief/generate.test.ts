import { describe, expect, it } from 'vitest';
import type { FMSFlightPlan } from '@/types/fms';
import {
  type GenerateOfpRequest,
  buildGenerateForm,
  describeGenerateForm,
  generateRequestForPlan,
  parseGenerateResponse,
  parseSignedInResponse,
  simbriefDate,
  validateGenerateRequest,
} from './generate';

const REQUEST: GenerateOfpRequest = {
  origin: 'EHAM',
  destination: 'EGLL',
  aircraftType: 'A320',
  route: 'SUGOL1S SUGOL UL980 LOGAN LOGAN2H',
  cruiseAltitudeFt: 24000,
  originRunway: '24',
  destinationRunway: '27L',
  alternate: 'EGKK',
  takeoffTimeMs: Date.UTC(2024, 7, 29, 3, 15),
  units: 'kgs',
};

describe('simbriefDate', () => {
  it('writes the UTC time the way SimBrief documents it', () => {
    expect(simbriefDate(Date.UTC(2024, 7, 29, 3, 15))).toBe('29 Aug 2024 - 03:15');
    expect(simbriefDate(Date.UTC(2026, 11, 1, 23, 5))).toBe('01 Dec 2026 - 23:05');
  });
});

describe('buildGenerateForm', () => {
  it('sends the whole plan', () => {
    expect(buildGenerateForm(REQUEST)).toEqual({
      orig: 'EHAM',
      dest: 'EGLL',
      type: 'A320',
      units: 'KGS',
      route: 'SUGOL1S SUGOL UL980 LOGAN LOGAN2H',
      fl: '24000',
      origrwy: '24',
      destrwy: '27L',
      altn_1_id: 'EGKK',
      date: '29 Aug 2024 - 03:15',
    });
  });

  it('leaves out what the pilot did not set, so SimBrief decides', () => {
    expect(
      buildGenerateForm({
        origin: 'KJFK',
        destination: 'KBOS',
        aircraftType: 'B738',
        route: '',
        cruiseAltitudeFt: null,
        takeoffTimeMs: null,
        units: 'lbs',
      })
    ).toEqual({ orig: 'KJFK', dest: 'KBOS', type: 'B738', units: 'LBS' });
  });
});

describe('validateGenerateRequest', () => {
  it('accepts a complete and a minimal request', () => {
    expect(validateGenerateRequest(REQUEST)).toEqual(REQUEST);
    expect(
      validateGenerateRequest({
        origin: 'KJFK',
        destination: 'KBOS',
        aircraftType: 'B738',
        route: '',
        cruiseAltitudeFt: null,
        takeoffTimeMs: null,
        units: 'lbs',
      })
    ).not.toBeNull();
  });

  it.each([
    ['a missing airport', { origin: '' }],
    ['an aircraft type with odd characters', { aircraftType: 'A320&pid=1' }],
    ['a route with a form separator', { route: 'SUGOL&static_id=x' }],
    ['a runway with a prefix', { originRunway: 'RW24' }],
    ['a level out of range', { cruiseAltitudeFt: 900_000 }],
    ['unknown units', { units: 'stone' }],
    ['a malformed alternate', { alternate: 'EG KK' }],
  ])('refuses %s', (_name, change) => {
    expect(validateGenerateRequest({ ...REQUEST, ...change })).toBeNull();
  });

  it('refuses anything that is not an object', () => {
    expect(validateGenerateRequest(null)).toBeNull();
    expect(validateGenerateRequest('EHAM')).toBeNull();
  });
});

describe('parseGenerateResponse', () => {
  it('reads the OFP on success', () => {
    const body = JSON.stringify({
      fetch: { status: 'Success' },
      params: { request_id: '1' },
      navlog: [{ ident: 'SUGOL' }],
      origin: { icao_code: 'EHAM' },
      destination: { icao_code: 'EGLL' },
    });
    const result = parseGenerateResponse({ data: body, error: null, statusCode: 200 });
    expect(result.success).toBe(true);
  });

  it('reports a refused token as not signed in', () => {
    expect(
      parseGenerateResponse({
        data: '{"error":"Unauthorized"}',
        error: 'HTTP 401',
        statusCode: 401,
      })
    ).toMatchObject({ success: false, code: 'not_signed_in' });
  });

  it("passes on SimBrief's own reason, wherever the body carries it", () => {
    const failed = (data: string) =>
      parseGenerateResponse({ data, error: 'HTTP 400', statusCode: 400 });
    expect(failed('{"fetch":{"status":"Error: Unknown aircraft type"}}')).toEqual({
      success: false,
      code: 'generate_failed',
      error: 'Unknown aircraft type',
    });
    expect(failed('{"error":"Route not found"}')).toMatchObject({ error: 'Route not found' });
    expect(failed('{"error":{"message":"Invalid origin"}}')).toMatchObject({
      error: 'Invalid origin',
    });
    expect(failed('<html>Bad gateway</html>')).toMatchObject({
      code: 'generate_failed',
      error: 'HTTP 400',
    });
  });

  // The body's shape is what api.simbrief.com/v2 answered on 2026-12-27; a pilot's 1CD2 to 7CO0
  // flight was refused the day before and the app showed only the code.
  it("shows SimBrief's sentence with its code, never the code alone", () => {
    const result = parseGenerateResponse({
      data: '{"message":"Error: Unknown departure airport (1CD2)","error":"INVALID_PARAM","error_id":"0eafc903"}',
      error: 'HTTP 400',
      statusCode: 400,
    });
    expect(result).toEqual({
      success: false,
      code: 'generate_failed',
      error: 'Unknown departure airport (1CD2) (INVALID_PARAM)',
    });
  });

  it('keeps a network failure as one', () => {
    expect(parseGenerateResponse({ data: null, error: 'Timeout after 120000ms' })).toMatchObject({
      success: false,
      code: 'network',
    });
  });
});

describe('generateRequestForPlan', () => {
  const fix = (id: string, via: string) => ({
    type: 11 as const,
    id,
    via,
    altitude: 29000,
    latitude: 50,
    longitude: 8,
  });
  // The Rotate MD-11 manual's example route, EDDM to EDDH.
  const plan: FMSFlightPlan = {
    version: 1100,
    departure: { icao: 'EDDM', runway: 'RW26L', sid: 'INPUD1N' },
    arrival: { icao: 'EDDH', runway: '23', star: 'RARUP1A', starTransition: 'RARUP' },
    waypoints: [
      { type: 1, id: 'EDDM', via: 'ADEP', altitude: 0, latitude: 48.35, longitude: 11.79 },
      fix('INPUD', 'DRCT'),
      fix('UPALA', 'Y102'),
      fix('LASTO', 'M726'),
      fix('ABGUS', 'DRCT'),
      { type: 1, id: 'EDDH', via: 'ADES', altitude: 0, latitude: 53.63, longitude: 9.99 },
    ],
  };
  const options = {
    aircraftType: 'md11',
    cruiseAltitudeFt: 32000,
    alternate: 'eddw',
    takeoffTimeMs: null,
    units: 'kgs' as const,
  };

  it('names the procedures, keeps the airways and leaves the airports out of the route', () => {
    const request = generateRequestForPlan(plan, options);
    expect(request).toEqual({
      origin: 'EDDM',
      destination: 'EDDH',
      aircraftType: 'MD11',
      route: 'INPUD1N INPUD Y102 UPALA M726 LASTO DCT ABGUS RARUP1A RARUP',
      cruiseAltitudeFt: 32000,
      originRunway: '26L',
      destinationRunway: '23',
      alternate: 'EDDW',
      takeoffTimeMs: null,
      units: 'kgs',
    });
    expect(validateGenerateRequest(request)).toEqual(request);
  });

  it('sends no route for a plan with no fix between the airports, so SimBrief finds one', () => {
    const direct: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EDDM' },
      arrival: { icao: 'EDDH' },
      waypoints: [plan.waypoints[0]!, plan.waypoints[5]!],
    };
    const request = generateRequestForPlan(direct, { ...options, alternate: undefined });
    expect(request.route).toBe('');
    expect(request.originRunway).toBeUndefined();
  });
});

describe('what main refuses from the window', () => {
  const bad = (change: Record<string, unknown>) =>
    validateGenerateRequest({ ...REQUEST, ...change });

  it('accepts the request as built and drops what it does not know', () => {
    expect(validateGenerateRequest(REQUEST)).toEqual(REQUEST);
    expect(validateGenerateRequest({ ...REQUEST, callback: 'x' })).toEqual(REQUEST);
    expect(validateGenerateRequest({ ...REQUEST, options: {} })).toEqual(REQUEST);
  });

  it('refuses a malformed field, whichever it is', () => {
    expect(validateGenerateRequest(null)).toBeNull();
    expect(validateGenerateRequest([REQUEST])).toBeNull();
    expect(bad({ origin: 'EH' })).toBeNull();
    expect(bad({ destination: 'EG&x=1' })).toBeNull();
    expect(bad({ aircraftType: 'A320&type=B738' })).toBeNull();
    expect(bad({ route: 'SUGOL\nUL980' })).toBeNull();
    expect(bad({ cruiseAltitudeFt: Number.NaN })).toBeNull();
    expect(bad({ cruiseAltitudeFt: 0 })).toBeNull();
    expect(bad({ cruiseAltitudeFt: undefined })).toBeNull();
    expect(bad({ takeoffTimeMs: -1 })).toBeNull();
    expect(bad({ units: 'KGS' })).toBeNull();
    expect(bad({ originRunway: '24X' })).toBeNull();
    expect(bad({ alternate: 'EGKK ' })).toBeNull();
    expect(bad({ passengers: 12.5 })).toBeNull();
    expect(bad({ cargo: -1 })).toBeNull();
    expect(bad({ options: ['cpt'] })).toBeNull();
    expect(bad({ options: { callback: 'x' } })).toBeNull();
    expect(bad({ options: { constructor: 'x' } })).toBeNull();
    expect(bad({ options: { flightrules: 'q' } })).toBeNull();
    expect(bad({ options: { taxiout: 15 } })).toBeNull();
  });
});

describe('a refused fetch as the signed-in pilot', () => {
  // SimBrief's own answer to `GET /v2/flightplans/1` on 2026-12-27, HTTP 400. The log said only
  // "bad_response (HTTP 400)" nine times in a week, and the pilot was told the reply was unreadable.
  const NO_PLAN =
    '{"message":"No flight plan found for Request ID: 1","error":"NO_OFP_FOUND","error_id":"x"}';

  it('reads "no flight plan" as that, with a 400 as with a 404', () => {
    expect(parseSignedInResponse({ data: NO_PLAN, error: 'HTTP 400', statusCode: 400 })).toEqual({
      success: false,
      code: 'no_plan',
      error: 'No flight plan found for Request ID: 1 (NO_OFP_FOUND)',
    });
    expect(
      parseSignedInResponse({ data: NO_PLAN, error: 'HTTP 404', statusCode: 404 })
    ).toMatchObject({ code: 'no_plan' });
  });

  it("keeps SimBrief's reason beside any other refusal", () => {
    expect(
      parseSignedInResponse({
        data: '{"message":"The client is not authorized to use this endpoint","error":"FORBIDDEN_ENDPOINT","error_id":"x"}',
        error: 'HTTP 403',
        statusCode: 403,
      })
    ).toEqual({
      success: false,
      code: 'bad_response',
      error: 'The client is not authorized to use this endpoint (FORBIDDEN_ENDPOINT)',
    });
  });
});

describe('the form as it is written to the log', () => {
  it('names every field sent and leaves out who the pilot is', () => {
    const line = describeGenerateForm(
      buildGenerateForm({
        ...REQUEST,
        options: { cpt: 'JANE DOE', callsign: 'KLM123', reg: 'PH-ABC', flightrules: 'i' },
      })
    );
    expect(line).toContain('orig=EHAM');
    expect(line).toContain('altn_1_id=EGKK');
    expect(line).toContain('flightrules=i');
    expect(line).toContain('cpt=(set)');
    expect(line).not.toMatch(/JANE|KLM123|PH-ABC/);
  });
});
