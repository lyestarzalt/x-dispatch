import { describe, expect, it } from 'vitest';
import { simbriefPaneSummary } from './simbriefPane';

const state = { signedIn: true, aircraftIcao: 'A333', airframeOwn: undefined, optionCount: 2 };

describe('simbriefPaneSummary', () => {
  it('reports an OFP made, even after an earlier failed try', () => {
    expect(simbriefPaneSummary({ created: true, failure: { code: 'network' } }, state)).toEqual({
      outcome: 'created',
      signed_in: true,
      aircraft_type: 'A333',
      airframe: 'default',
      options_set: 2,
      error_code: null,
    });
  });

  it('reports a failed Create by its code, and an unknown one as other', () => {
    const failed = (failure: unknown) =>
      simbriefPaneSummary({ created: false, failure }, { ...state, airframeOwn: false });
    expect(failed({ code: 'generate_failed', message: 'Unknown aircraft' })).toMatchObject({
      outcome: 'failed',
      airframe: 'shared',
      error_code: 'generate_failed',
    });
    expect(failed(new Error('boom')).error_code).toBe('other');
  });

  it('reports a visit that never pressed Create as left', () => {
    expect(
      simbriefPaneSummary(
        { created: false, failure: null },
        { signedIn: false, aircraftIcao: undefined, airframeOwn: true, optionCount: 0 }
      )
    ).toEqual({
      outcome: 'left',
      signed_in: false,
      aircraft_type: null,
      airframe: 'own',
      options_set: 0,
      error_code: null,
    });
  });
});
