import { describe, expect, it } from 'vitest';
import type { FMSFlightPlan } from '@/types/fms';
import { garminGfp, routeString } from './routeString';

const fix = (id: string, via: string) => ({
  type: 11 as const,
  id,
  via,
  altitude: 29000,
  latitude: 50,
  longitude: 8,
});

/** The Rotate MD-11 manual's own example, EDDM to EDDH. */
const munichHamburg: FMSFlightPlan = {
  version: 1100,
  departure: { icao: 'EDDM', runway: '26L', sid: 'INPUD1N' },
  arrival: { icao: 'EDDH', runway: '23', star: 'RARUP1A', starTransition: 'RARUP' },
  waypoints: [
    { type: 1, id: 'EDDM', via: 'ADEP', altitude: 0, latitude: 48.35, longitude: 11.79 },
    fix('INPUD', 'DRCT'),
    fix('UPALA', 'Y102'),
    fix('LASTO', 'M726'),
    fix('ABGUS', 'DRCT'),
    fix('DIRBO', 'DRCT'),
    fix('RARUP', 'T902'),
    { type: 1, id: 'EDDH', via: 'ADES', altitude: 0, latitude: 53.63, longitude: 9.99 },
  ],
};

describe('routeString', () => {
  it('writes the SID and STAR keywords, DCT between direct legs and none around the procedures', () => {
    expect(routeString(munichHamburg, { procedures: 'generic' })).toBe(
      'EDDM SID INPUD Y102 UPALA M726 LASTO DCT ABGUS DCT DIRBO T902 RARUP STAR EDDH'
    );
  });

  it('collapses consecutive legs on one airway to its exit fix', () => {
    const plan: FMSFlightPlan = {
      ...munichHamburg,
      waypoints: [
        munichHamburg.waypoints[0]!,
        fix('INPUD', 'DRCT'),
        fix('AAA', 'Y102'),
        fix('BBB', 'Y102'),
        fix('UPALA', 'Y102'),
        munichHamburg.waypoints[7]!,
      ],
    };
    expect(routeString(plan, { procedures: 'generic' })).toBe(
      'EDDM SID INPUD Y102 UPALA STAR EDDH'
    );
  });

  it('treats a NAT track like a direct leg, as the sim knows no tracks', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EIDW' },
      arrival: { icao: 'KJFK' },
      waypoints: [
        { type: 1, id: 'EIDW', via: 'ADEP', altitude: 0, latitude: 53.4, longitude: -6.3 },
        fix('MALOT', 'DRCT'),
        fix('5250N', 'NATA'),
        fix('5340N', 'NATA'),
        { type: 1, id: 'KJFK', via: 'ADES', altitude: 0, latitude: 40.6, longitude: -73.8 },
      ],
    };
    expect(routeString(plan, { procedures: 'generic' })).toBe(
      'EIDW SID MALOT DCT 5250N DCT 5340N STAR KJFK'
    );
  });

  it('names the procedures and their transitions, the departure runway and the level', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EGLL', runway: 'RW27L', sid: 'BPK7G' },
      arrival: { icao: 'EHAM', runway: '18R', star: 'REDF1A', starTransition: 'REDFA' },
      waypoints: [
        { type: 1, id: 'EGLL', via: 'ADEP', altitude: 0, latitude: 51.47, longitude: -0.46 },
        fix('BPK', 'DRCT'),
        fix('CLN', 'DRCT'),
        fix('REDFA', 'UL620'),
        { type: 1, id: 'EHAM', via: 'ADES', altitude: 0, latitude: 52.3, longitude: 4.76 },
      ],
    };
    expect(
      routeString(plan, { procedures: 'named', departureRunway: true, flightLevelFt: 25000 })
    ).toBe('EGLL 27L BPK7G BPK DCT CLN UL620 REDFA REDF1A REDFA EHAM FL250');
  });

  it('writes DCT after the departure and before the destination when no procedure is named', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EGLL', runway: '27L' },
      arrival: { icao: 'EHAM' },
      waypoints: [
        { type: 1, id: 'EGLL', via: 'ADEP', altitude: 0, latitude: 51.47, longitude: -0.46 },
        fix('BPK', 'DRCT'),
        fix('REDFA', 'UL620'),
        { type: 1, id: 'EHAM', via: 'ADES', altitude: 0, latitude: 52.3, longitude: 4.76 },
      ],
    };
    expect(routeString(plan, { procedures: 'named', departureRunway: true })).toBe(
      'EGLL 27L DCT BPK UL620 REDFA EHAM'
    );
    expect(routeString(plan, { procedures: 'named', departureRunway: true, finalDct: true })).toBe(
      'EGLL 27L DCT BPK UL620 REDFA DCT EHAM'
    );
  });

  it('does not repeat a SID transition that is also the first enroute fix', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EGLL', sid: 'BPK7G', sidTransition: 'BPK' },
      arrival: { icao: 'EHAM' },
      waypoints: [
        { type: 1, id: 'EGLL', via: 'ADEP', altitude: 0, latitude: 51.47, longitude: -0.46 },
        fix('BPK', 'DRCT'),
        fix('REDFA', 'UL620'),
        { type: 1, id: 'EHAM', via: 'ADES', altitude: 0, latitude: 52.3, longitude: 4.76 },
      ],
    };
    expect(routeString(plan, { procedures: 'named' })).toBe('EGLL BPK7G BPK UL620 REDFA EHAM');
  });

  it('flies direct to the first fix even when the trimmed route starts on an airway', () => {
    const plan: FMSFlightPlan = {
      ...munichHamburg,
      waypoints: [
        munichHamburg.waypoints[0]!,
        fix('INPUD', 'Y102'),
        fix('UPALA', 'Y102'),
        munichHamburg.waypoints[7]!,
      ],
    };
    expect(routeString(plan, { procedures: 'generic' })).toBe(
      'EDDM SID INPUD Y102 UPALA STAR EDDH'
    );
  });
});

describe('garminGfp', () => {
  it('writes airports, airways and directs in the GTN notation', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EDDM' },
      arrival: { icao: 'EDDH' },
      waypoints: munichHamburg.waypoints,
    };
    expect(garminGfp(plan)).toBe(
      'FPN/RI:F:EDDM:F:INPUD.Y102.UPALA.M726.LASTO:F:ABGUS:F:DIRBO.T902.RARUP:F:EDDH'
    );
  });

  it('names the SID with its runway, the STAR with its runway and the approach', () => {
    expect(garminGfp(munichHamburg)).toBe(
      'FPN/RI:DA:EDDM:D:INPUD1N:R:26L:F:INPUD.Y102.UPALA.M726.LASTO:F:ABGUS:F:DIRBO.T902.RARUP:AA:EDDH:A:RARUP1A.RARUP(23O)'
    );
    const withApproach: FMSFlightPlan = {
      ...munichHamburg,
      departure: { icao: 'EDDM', runway: '26L', sid: 'INPUD1N', sidTransition: 'INPUD' },
      arrival: { ...munichHamburg.arrival, approach: 'I23', approachTransition: 'DHN' },
    };
    expect(garminGfp(withApproach)).toContain(':D:INPUD1N.INPUD:R:26L:F:');
    expect(garminGfp(withApproach).endsWith(':A:RARUP1A.RARUP(23O):AP:I23.DHN')).toBe(true);
  });

  it('joins the airports directly when there is no enroute fix', () => {
    const plan: FMSFlightPlan = {
      version: 1100,
      departure: { icao: 'EDDM' },
      arrival: { icao: 'EDDH' },
      waypoints: [munichHamburg.waypoints[0]!, munichHamburg.waypoints[7]!],
    };
    expect(garminGfp(plan)).toBe('FPN/RI:F:EDDM:F:EDDH');
  });
});
