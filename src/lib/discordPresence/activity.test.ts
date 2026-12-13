import { describe, expect, it } from 'vitest';
import {
  PRESENCE_OFF,
  type PresenceInput,
  buildPresenceRequest,
  parsePresenceRequest,
  samePresenceRequest,
} from './activity';

const FLIGHT: PresenceInput = {
  presence: true,
  flightDetails: true,
  departureIcao: 'EHAM',
  arrivalIcao: 'EGLL',
  aircraftType: 'B738',
};

describe('buildPresenceRequest', () => {
  it('is off when the pilot turned the presence off', () => {
    expect(buildPresenceRequest({ ...FLIGHT, presence: false })).toEqual(PRESENCE_OFF);
  });

  it('shows the app alone while flight details are off', () => {
    expect(buildPresenceRequest({ ...FLIGHT, flightDetails: false })).toEqual({ enabled: true });
  });

  it('shows the route and the aircraft type with flight details on', () => {
    expect(buildPresenceRequest(FLIGHT)).toEqual({
      enabled: true,
      details: 'EHAM to EGLL',
      state: 'B738',
    });
  });

  it('leaves the route out until both ends are known', () => {
    expect(buildPresenceRequest({ ...FLIGHT, arrivalIcao: null })).toEqual({
      enabled: true,
      state: 'B738',
    });
  });

  it('leaves the aircraft out while X-Plane is not connected or reports no type', () => {
    expect(buildPresenceRequest({ ...FLIGHT, aircraftType: null }).state).toBeUndefined();
    expect(buildPresenceRequest({ ...FLIGHT, aircraftType: ' ' }).state).toBeUndefined();
  });
});

describe('parsePresenceRequest', () => {
  it('turns the presence off for anything unreadable', () => {
    expect(parsePresenceRequest(null)).toEqual(PRESENCE_OFF);
    expect(parsePresenceRequest('on')).toEqual(PRESENCE_OFF);
    expect(parsePresenceRequest({ enabled: 'yes', details: 'EHAM to EGLL' })).toEqual(PRESENCE_OFF);
  });

  it('keeps readable lines and drops the rest', () => {
    expect(parsePresenceRequest({ enabled: true, details: 'EHAM to EGLL', state: 42 })).toEqual({
      enabled: true,
      details: 'EHAM to EGLL',
    });
  });

  it('drops a line Discord would refuse as too short and cuts one that is too long', () => {
    const parsed = parsePresenceRequest({ enabled: true, details: 'A', state: 'x'.repeat(300) });
    expect(parsed.details).toBeUndefined();
    expect(parsed.state).toHaveLength(128);
  });
});

describe('samePresenceRequest', () => {
  it('compares the switch and both lines', () => {
    expect(samePresenceRequest({ enabled: true }, { enabled: true })).toBe(true);
    expect(samePresenceRequest({ enabled: true }, { enabled: true, state: 'B738' })).toBe(false);
    expect(samePresenceRequest({ enabled: true }, PRESENCE_OFF)).toBe(false);
  });
});
