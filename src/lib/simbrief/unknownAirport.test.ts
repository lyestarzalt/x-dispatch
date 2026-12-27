import { describe, expect, it } from 'vitest';
import { EMPTY_DISPATCH_DRAFT } from './dispatchDraft';
import { parseGenerateResponse } from './generate';
import { unknownAirportFields, unknownAirportIn } from './unknownAirport';

// The flight a pilot could not create on 2026-12-26: SimBrief has 7CO0 and KLMO, not 1CD2.
const DRAFT = { ...EMPTY_DISPATCH_DRAFT, origin: '1cd2', destination: '7CO0', alternate: 'KLMO' };

describe('the airport SimBrief refused', () => {
  // The four reasons are SimBrief's own, as api.simbrief.com/v2 answered on 2026-12-27.
  it("is read from SimBrief's reason", () => {
    expect(unknownAirportIn('Unknown departure airport (1CD2) (INVALID_PARAM)')).toBe('1CD2');
    expect(unknownAirportIn('Unknown arrival airport (1CD2) (INVALID_PARAM)')).toBe('1CD2');
    expect(unknownAirportIn('Unknown alternate airport (1CD2) (INVALID_PARAM)')).toBe('1CD2');
    expect(unknownAirportIn('Unknown aircraft type (INVALID_PARAM)')).toBeNull();
    expect(unknownAirportIn('Timeout after 120000ms')).toBeNull();
  });

  it('is read from the whole answer as main passes it on', () => {
    const result = parseGenerateResponse({
      data: '{"message":"Unknown departure airport (1CD2)","error":"INVALID_PARAM","error_id":"x"}',
      error: 'HTTP 400',
      statusCode: 400,
    });
    expect(result.success ? null : unknownAirportIn(result.error)).toBe('1CD2');
  });

  it('marks every field of the draft that holds it', () => {
    expect(unknownAirportFields(DRAFT, ['1CD2'])).toEqual(['origin']);
    expect(unknownAirportFields({ ...DRAFT, alternate: '1CD2' }, ['1CD2'])).toEqual([
      'origin',
      'alternate',
    ]);
    expect(unknownAirportFields(DRAFT, [])).toEqual([]);
    expect(unknownAirportFields({ ...DRAFT, origin: 'KBJC' }, ['1CD2'])).toEqual([]);
  });
});
