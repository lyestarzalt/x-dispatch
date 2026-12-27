import { describe, expect, it } from 'vitest';
import {
  parsePerformanceResponse,
  performanceUrl,
  readPerformance,
  validatePerformanceRequest,
} from './performanceCalc';

const request = {
  kind: 'takeoff',
  airport: 'EHAM',
  runway: '24',
  aircraft: 'A320',
  weight: 70000,
  units: 'kgs',
  options: { flap_setting: '2', surface_condition: 'wet' },
};

describe('performance calculator request', () => {
  it('builds the address with SimBrief parameter names', () => {
    const valid = validatePerformanceRequest(request);
    expect(valid).not.toBeNull();
    expect(performanceUrl(valid!)).toBe(
      'https://api.simbrief.com/v2/performance/takeoff?airport=EHAM&runway=24&aircraft=A320&weight=70000&weight_units=kgs&flap_setting=2&surface_condition=wet'
    );
  });

  it('refuses unknown options and malformed parts', () => {
    expect(validatePerformanceRequest({ ...request, kind: 'cruise' })).toBeNull();
    expect(validatePerformanceRequest({ ...request, runway: '24&x=1' })).toBeNull();
    expect(validatePerformanceRequest({ ...request, weight: 70000.5 })).toBeNull();
    expect(validatePerformanceRequest({ ...request, options: { callback: 'x' } })).toBeNull();
    expect(validatePerformanceRequest({ ...request, options: { wind: 'calm' } })).toBeNull();
  });
});

describe('performance calculator answer', () => {
  it('reports a refused sign-in and an error body with its reason', () => {
    expect(parsePerformanceResponse({ statusCode: 401, data: '{}', error: null })).toMatchObject({
      success: false,
      code: 'not_signed_in',
    });
    expect(
      parsePerformanceResponse({ statusCode: 400, data: '{"error":"Unknown runway"}', error: null })
    ).toEqual({ success: false, code: 'failed', error: 'Unknown runway' });
    expect(
      parsePerformanceResponse({
        statusCode: 400,
        data: '{"message":"Invalid param: runway","error":"INVALID_PARAM"}',
        error: null,
      })
    ).toEqual({ success: false, code: 'failed', error: 'Invalid param: runway (INVALID_PARAM)' });
  });

  // Field names and figures as SimBrief answered for an A333 at DAAG 23 and DAAE 26, 2026-12-19.
  const takeoff = {
    inputs: {
      wind_direction: 250,
      wind_speed: 17,
      temperature: 23,
      altimeter: '29.97',
      surface_condition: 'Dry',
      weight_units: 'lbs',
      length_units: 'ft',
    },
    runway: {
      identifier: '23',
      length_tora: 11483,
      length_lda: 11483,
      headwind_component: 16,
      crosswind_component: 5,
    },
    result: {
      weight: 324427,
      flap_setting: '1',
      thrust_setting: 'FLEX',
      bleed_setting: 'ON',
      anti_ice_setting: 'OFF',
      flex_temperature: 53,
      max_weight: 513676,
      speeds_v1: 127,
      speeds_vr: 127,
      speeds_v2: 138,
      speeds_other: 195,
      speeds_other_id: 'GREEN DOT',
      thrust_value: false,
      distance_decide: 4474,
      distance_reject: 5498,
      distance_margin: 5985,
      distance_continue: 6083,
      sufficient_runway: true,
      limit_code_long: 'Max Takeoff Weight',
    },
    remarks: [],
    message: 'TAKEOFF PERFORMANCE',
  };

  it('reads a takeoff: speeds, settings, the two V1 distances against TORA, wind and limit', () => {
    expect(readPerformance('takeoff', takeoff)).toEqual({
      kind: 'takeoff',
      speeds: [
        { label: 'V1', kt: 127 },
        { label: 'VR', kt: 127 },
        { label: 'V2', kt: 138 },
        { label: 'GREEN DOT', kt: 195 },
      ],
      settings: [
        { name: 'flaps', value: '1' },
        { name: 'thrust', value: 'FLEX' },
        { name: 'bleeds', value: 'ON' },
        { name: 'anti_ice', value: 'OFF' },
      ],
      flexTemperatureC: 53,
      runwayIdent: '23',
      availableFt: 11483,
      distances: [
        { name: 'acceleratestop', ft: 5498 },
        { name: 'accelerate_go', ft: 6083 },
      ],
      sufficientRunway: true,
      headwindKt: 16,
      crosswindKt: 5,
      maxWeight: 513676,
      limit: 'Max Takeoff Weight',
      weightUnits: 'lbs',
      wind: '250/17',
      temperatureC: 23,
      altimeter: '29.97',
      surface: 'Dry',
      report: 'TAKEOFF PERFORMANCE',
    });
  });

  it('reads a landing against LDA, and metres as feet', () => {
    const landing = readPerformance('landing', {
      inputs: { weight_units: 'kgs', length_units: 'm' },
      runway: { identifier: '26', length_tora: 2400, length_lda: 2000 },
      result: {
        flap_setting: 'FULL',
        brake_setting: 'AUTO LOW',
        reverser_credit: 'YES',
        max_weight: 187000,
        actual_distance: 1000,
        factored_distance: 1500,
        sufficient_runway: false,
        speeds_vref: 126,
        speeds_vadd: 0,
        speeds_vapp: 126,
        limit_code_long: 'Max Landing Weight',
      },
    });
    expect(landing?.speeds).toEqual([
      { label: 'VREF', kt: 126 },
      { label: 'VAPP', kt: 126 },
    ]);
    expect(landing?.settings.map((s) => s.name)).toEqual(['flaps', 'brakes', 'reversers']);
    expect(landing?.availableFt).toBeCloseTo(6561.7, 0);
    expect(landing?.distances.map((d) => Math.round(d.ft))).toEqual([3281, 4921]);
    expect(landing?.sufficientRunway).toBe(false);
    expect(landing?.weightUnits).toBe('kgs');
    expect(landing?.flexTemperatureC).toBeNull();
    expect(landing?.wind).toBe('');
  });

  it('gives nothing for an answer without a result', () => {
    expect(readPerformance('takeoff', { inputs: {}, message: 'x' })).toBeNull();
  });
});
