import { describe, expect, it } from 'vitest';
import { CONTROLS_AT_REST, controlOf, controlsOf, drivenExtents, drivenValue } from './movingParts';

describe('controlOf', () => {
  it('names the control X-Plane datarefs belong to, and none for the rest', () => {
    expect(controlOf('sim/flightmodel2/gear/deploy_ratio[1]')).toBe('gear');
    expect(controlOf('sim/flightmodel2/wing/flap2_deg[0]')).toBe('flaps');
    expect(controlOf('sim/flightmodel2/controls/slat1_deploy_ratio')).toBe('slats');
    expect(controlOf('sim/flightmodel2/wing/spoiler1_deg[2]')).toBe('speedbrakes');
    expect(controlOf('sim/flightmodel2/engines/thrust_reverser_deploy_ratio[0]')).toBe('reversers');
    expect(controlOf('sim/flightmodel2/misc/door_open_ratio[3]')).toBe('doors');
    expect(controlOf('sim/flightmodel2/gear/tire_vertical_deflection_mtr[0]')).toBeNull();
    expect(controlOf('laminar/B738/flt_ctrls/speedbrake_lever')).toBeNull();
  });
});

describe('controlsOf, drivenExtents and drivenValue', () => {
  const turn = (dataref: string, keys: [number, number][]) => ({
    kind: 'turn' as const,
    dataref,
    axis: [1, 0, 0] as [number, number, number],
    keys,
    held: true,
    loop: 0,
  });
  const flap = turn('sim/flightmodel2/wing/flap1_deg[0]', [
    [0, 0],
    [40, 35],
  ]);
  const door = turn('sim/flightmodel2/misc/door_open_ratio[0]', [
    [0, 0],
    [1, 90],
  ]);

  it('lists the controls of a chain once each, in the order they are offered', () => {
    expect(controlsOf([door, { kind: 'fixed', matrix: [] }, flap, flap])).toEqual([
      'flaps',
      'doors',
    ]);
  });

  it('gives a dataref one value: a share of the farthest value any part keys it on', () => {
    const short = turn(flap.dataref, [
      [0, 0],
      [20, 10],
    ]);
    const down = turn('sim/flightmodel2/wing/spoiler1_deg[0]', [
      [-30, 10],
      [0, 0],
    ]);
    const extents = drivenExtents([[short], [flap, down]]);
    const half = { ...CONTROLS_AT_REST, flaps: 0.5, speedbrakes: 1 };
    expect(drivenValue(flap.dataref, extents, half)).toBe(20);
    expect(drivenValue(down.dataref, extents, half)).toBe(-30);
    expect(drivenValue(flap.dataref, extents, CONTROLS_AT_REST)).toBe(0);
    expect(drivenValue('sim/time/local_time_sec', extents, half)).toBe(0);
  });
});
