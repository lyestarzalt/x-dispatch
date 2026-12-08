import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, builtinProfile, profileForAircraft } from './builtin';
import { parseLnmperf, writeLnmperf } from './lnmperf';

describe('built-in profiles', () => {
  it('has a complete profile for every type, with every stage flying', () => {
    expect(Object.keys(BUILTIN_PROFILES).length).toBeGreaterThan(10);
    for (const [type, entry] of Object.entries(BUILTIN_PROFILES)) {
      const p = entry.profile;
      expect(p.aircraftType).toBe(type);
      expect(type).toMatch(/^[A-Z0-9]{2,4}$/);
      for (const stage of [p.climb, p.cruise, p.descent]) {
        expect(stage.speedKt).toBeGreaterThan(100);
        expect(stage.fuelFlowLbsPerHour).toBeGreaterThan(0);
      }
      expect(p.climb.verticalSpeedFpm).toBeGreaterThan(0);
      expect(p.descent.verticalSpeedFpm).toBeGreaterThan(0);
      // Climb burns more than cruise, cruise more than the idle descent.
      expect(p.climb.fuelFlowLbsPerHour).toBeGreaterThan(p.cruise.fuelFlowLbsPerHour);
      expect(p.cruise.fuelFlowLbsPerHour).toBeGreaterThan(p.descent.fuelFlowLbsPerHour);
      expect(p.usableFuelLbs).toBeGreaterThan(0);
      expect(entry.source).toMatch(/^OpenAP /);
    }
  });

  it('finds a type whatever its case, and has nothing for one it does not model', () => {
    expect(builtinProfile(' b738 ')?.profile.aircraftType).toBe('B738');
    expect(builtinProfile('C172')).toBeUndefined();
  });

  it('takes the usable fuel from the .acf when it states one', () => {
    const table = builtinProfile('B738')!.profile.usableFuelLbs;
    expect(profileForAircraft({ icao: 'B738', maxFuel: 46063 })?.usableFuelLbs).toBe(46063);
    expect(profileForAircraft({ icao: 'B738', maxFuel: 0 })?.usableFuelLbs).toBe(table);
    expect(profileForAircraft({ icao: 'C172', maxFuel: 318 })).toBeUndefined();
  });

  it('exports as a file that reads back the same', () => {
    const p = builtinProfile('A320')!.profile;
    const again = parseLnmperf(
      writeLnmperf(p, { programName: 'X-Dispatch', programVersion: 'test', now: new Date(0) })
    );
    expect(again.ok && again.profile).toEqual(p);
  });
});
