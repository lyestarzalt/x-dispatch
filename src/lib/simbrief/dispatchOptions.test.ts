import { describe, expect, it } from 'vitest';
import { dispatchOptionFields, validateDispatchOptions } from './dispatchOptions';
import { buildGenerateForm, validateGenerateRequest } from './generate';

describe('dispatch options', () => {
  it('accepts known options that match their pattern', () => {
    expect(
      validateDispatchOptions({ airline: 'BAW', fltnum: '182', contpct: '0.05/15', maps: '-1' })
    ).toEqual({ airline: 'BAW', fltnum: '182', contpct: '0.05/15', maps: '-1' });
    expect(validateDispatchOptions(undefined)).toEqual({});
  });

  it('refuses an unknown parameter or a malformed value', () => {
    expect(validateDispatchOptions({ callback_url: 'https://example.com' })).toBeNull();
    expect(validateDispatchOptions({ airline: 'british airways' })).toBeNull();
    expect(validateDispatchOptions({ taxifuel: 700 })).toBeNull();
    expect(validateDispatchOptions({ manualrmk: 'A&B=C' })).toBeNull();
    expect(validateDispatchOptions([])).toBeNull();
  });

  it('sends fuel amounts as weights', () => {
    expect(dispatchOptionFields({ addedfuel: '1000', tankering: '500', minfod: '3000' })).toEqual({
      addedfuel: '1000',
      addedfuel_units: 'wgt',
      addedfuel_label: 'extra',
      tankering: '500',
      tankering_units: 'wgt',
      minfod: '3000',
      minfod_units: 'wgt',
    });
  });

  it('carries the options through the request check into the form', () => {
    const request = validateGenerateRequest({
      origin: 'EHAM',
      destination: 'EGLL',
      aircraftType: 'A320',
      route: '',
      cruiseAltitudeFt: null,
      takeoffTimeMs: null,
      units: 'kgs',
      options: { callsign: 'KLM1001', planformat: 'klm', stepclimbs: '0' },
    });
    expect(request).not.toBeNull();
    expect(buildGenerateForm(request!)).toMatchObject({
      orig: 'EHAM',
      dest: 'EGLL',
      type: 'A320',
      callsign: 'KLM1001',
      planformat: 'klm',
      stepclimbs: '0',
    });
  });

  it('refuses the whole request when an option is not allowed', () => {
    expect(
      validateGenerateRequest({
        origin: 'EHAM',
        destination: 'EGLL',
        aircraftType: 'A320',
        route: '',
        cruiseAltitudeFt: null,
        takeoffTimeMs: null,
        units: 'kgs',
        options: { static_id: 'X' },
      })
    ).toBeNull();
  });
});
