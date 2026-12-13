import { describe, expect, it } from 'vitest';
import {
  locateRouteSteps,
  removeRouteStep,
  routeSteps,
  setRouteStep,
  stepNote,
  stepStatuses,
} from './stepClimbs';

describe('routeSteps', () => {
  it('reads each level change filed after a fix, in route order', () => {
    expect(routeSteps('MAXIT Y803 SFD/N0450F360 UM605 PETAX/N0452F380 DCT BIBAX')).toEqual([
      { fix: 'SFD', altitudeFt: 36000 },
      { fix: 'PETAX', altitudeFt: 38000 },
    ]);
  });

  it('reads a level filed without a speed, an altitude, and metric levels', () => {
    expect(routeSteps('AAA/F340 BBB/N0120A045 CCC/K0830S1130 DDD/M0840')).toEqual([
      { fix: 'AAA', altitudeFt: 34000 },
      { fix: 'BBB', altitudeFt: 4500 },
      { fix: 'CCC', altitudeFt: 37073 },
      { fix: 'DDD', altitudeFt: 27559 },
    ]);
  });

  it('reads a level change at a coordinate', () => {
    expect(routeSteps('43N040W/M082F380')).toEqual([{ fix: '43N040W', altitudeFt: 38000 }]);
  });

  it('has no step for a change to VFR, an airport with its runway or a decimal coordinate', () => {
    expect(routeSteps('SUGOL/N0120VFR EGLL/27R 52.5/10.25 DCT')).toEqual([]);
  });
});

describe('stepNote', () => {
  it('writes the speed in knots, four digits, and the level in hundreds of feet', () => {
    expect(stepNote(36000, 452)).toBe('N0452F360');
    expect(stepNote(9000, 98.4)).toBe('N0098F090');
  });

  it('writes the level alone without a speed', () => {
    expect(stepNote(36000, null)).toBe('F360');
  });
});

describe('locateRouteSteps', () => {
  const ids = ['EGLL', 'MAXIT', 'SFD', 'XAMAB', 'PETAX', 'SFD', 'LFPG'];

  it('finds each step at its fix, in order, each after the one before', () => {
    expect(
      locateRouteSteps(ids, [
        { fix: 'SFD', altitudeFt: 36000 },
        { fix: 'PETAX', altitudeFt: 38000 },
        { fix: 'SFD', altitudeFt: 34000 },
      ])
    ).toEqual([
      { waypointIndex: 2, altitudeFt: 36000, routeIndex: 0 },
      { waypointIndex: 4, altitudeFt: 38000, routeIndex: 1 },
      { waypointIndex: 5, altitudeFt: 34000, routeIndex: 2 },
    ]);
  });

  it('keeps each step numbered as filed when one before it is not in the plan', () => {
    expect(
      locateRouteSteps(ids, [
        { fix: 'NOPE', altitudeFt: 36000 },
        { fix: 'PETAX', altitudeFt: 38000 },
      ])
    ).toEqual([{ waypointIndex: 4, altitudeFt: 38000, routeIndex: 1 }]);
  });

  it('leaves out a step whose fix is not in the plan', () => {
    expect(locateRouteSteps(ids, [{ fix: 'NOPE', altitudeFt: 36000 }])).toEqual([]);
  });
});

describe('stepStatuses', () => {
  it('tells a flown step from one off the route and one the profile left out', () => {
    const located = [
      { waypointIndex: 2, altitudeFt: 36000, routeIndex: 0 },
      { waypointIndex: 7, altitudeFt: 38000, routeIndex: 2 },
    ];
    expect(stepStatuses(3, located, [1])).toEqual(['flown', 'notOnRoute', 'notFlown']);
    expect(stepStatuses(0, [], [])).toEqual([]);
  });
});

describe('removeRouteStep', () => {
  it('takes one filed step off and leaves its fix and the other steps', () => {
    const route = 'MAXIT Y803 SFD/N0450F360 UM605 PETAX/F380 DCT BIBAX/N0120VFR';
    expect(removeRouteStep(route, 1)).toBe(
      'MAXIT Y803 SFD/N0450F360 UM605 PETAX DCT BIBAX/N0120VFR'
    );
    expect(removeRouteStep(route, 0)).toBe('MAXIT Y803 SFD UM605 PETAX/F380 DCT BIBAX/N0120VFR');
    expect(removeRouteStep(route, 5)).toBe(route);
  });
});

describe('setRouteStep', () => {
  const enroute = [
    { id: 'MAXIT', via: 'DCT' },
    { id: 'SFD', via: 'Y803' },
    { id: 'XAMAB', via: 'UM605' },
    { id: 'PETAX', via: 'UM605' },
    { id: 'BIBAX', via: 'DCT' },
  ];
  const route = 'MAXIT Y803 SFD UM605 PETAX DCT BIBAX';

  it('adds the note to a fix named in the route', () => {
    expect(setRouteStep(route, enroute, 1, 'N0450F360')).toBe(
      'MAXIT Y803 SFD/N0450F360 UM605 PETAX DCT BIBAX'
    );
  });

  it('replaces the note a fix already has', () => {
    expect(setRouteStep('MAXIT Y803 SFD/N0450F360 UM605 PETAX DCT BIBAX', enroute, 1, 'F380')).toBe(
      'MAXIT Y803 SFD/F380 UM605 PETAX DCT BIBAX'
    );
  });

  it('removes the note', () => {
    expect(setRouteStep('MAXIT Y803 SFD/N0450F360 UM605 PETAX DCT BIBAX', enroute, 1, null)).toBe(
      route
    );
  });

  it('names a fix inside an airway by splitting the airway at it', () => {
    expect(setRouteStep(route, enroute, 2, 'F360')).toBe(
      'MAXIT Y803 SFD UM605 XAMAB/F360 UM605 PETAX DCT BIBAX'
    );
  });

  it('tells apart two visits of the same fix', () => {
    const twice = [
      { id: 'AAA', via: 'DCT' },
      { id: 'BBB', via: 'DCT' },
      { id: 'AAA', via: 'DCT' },
    ];
    expect(setRouteStep('AAA BBB AAA', twice, 2, 'F360')).toBe('AAA BBB AAA/F360');
  });

  it('gives null when the fix cannot be named in the route', () => {
    expect(setRouteStep('MAXIT PETAX', enroute, 2, 'F360')).toBeNull();
    expect(setRouteStep(route, enroute, 9, 'F360')).toBeNull();
  });
});
