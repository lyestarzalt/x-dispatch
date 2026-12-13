import { describe, expect, it } from 'vitest';
import { sanitizeEvent } from './events';
import { rescanKindOf, startupSteps } from './startupSteps';

describe('startupSteps', () => {
  it('splits a start into its steps', () => {
    expect(
      startupSteps({
        loading_started: 900,
        status_known: 7_400,
        data_ready: 7_450,
        airports_listed: 8_100,
      })
    ).toEqual({ boot: '500ms_2s', check: '5_10s', load: 'under_500ms', airports: '500ms_2s' });
  });

  it('leaves out a step that did not finish', () => {
    expect(startupSteps({ loading_started: 300, status_known: 400 })).toEqual({
      boot: 'under_500ms',
      check: 'under_500ms',
    });
    expect(startupSteps({})).toEqual({});
  });

  it('gives values the app_ready event accepts', () => {
    const properties = {
      startup: '5_10s',
      from_cache: false,
      rescan: 'scenery_only',
      ...startupSteps({
        loading_started: 100,
        status_known: 200,
        data_ready: 40_000,
        airports_listed: 40_100,
      }),
    };
    expect(sanitizeEvent('app_ready', properties)?.properties).toMatchObject(properties);
  });
});

describe('rescanKindOf', () => {
  const airports = (messageKey: string) => ({ step: 'airports', messageKey });

  it('names a read of the global file a full rescan, whatever follows', () => {
    let kind = rescanKindOf(airports('loading.messages.sceneryChanged'), null);
    expect(kind).toBeNull();
    kind = rescanKindOf(airports('loading.messages.globalAirports'), kind);
    kind = rescanKindOf(airports('loading.messages.customScenery'), kind);
    expect(kind).toBe('airports_full');
  });

  it('names a read of the packs alone a scenery rescan', () => {
    expect(rescanKindOf(airports('loading.messages.customScenery'), null)).toBe('scenery_only');
  });

  it('ignores the other data steps', () => {
    expect(
      rescanKindOf({ step: 'navaids', messageKey: 'loading.messages.customScenery' }, null)
    ).toBeNull();
  });
});
