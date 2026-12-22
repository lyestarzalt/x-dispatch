import { describe, expect, it } from 'vitest';
import type { AircraftModel, AircraftModelPart } from '@/types/aircraftModel';
import { addonPartLabel, addonPartSwitches, hiddenParts } from './addonParts';

const part = (hiddenBy?: string) => ({ hiddenBy }) as AircraftModelPart;
const model = (...parts: AircraftModelPart[]) => ({ parts }) as AircraftModel;

describe('addonPartSwitches', () => {
  it('lists each dataref once, outside first, then the cabin, in file order', () => {
    const outside = model(
      part(),
      part('laminar/B738/airstairs_hide'),
      part('laminar/B738/hud_disable'),
      part('laminar/B738/hud_disable')
    );
    const cabin = model(part('laminar/B738/hud_disable'), part('laminar/B738/layout_0_hide'));
    expect(addonPartSwitches([outside, null, undefined, cabin])).toEqual([
      'laminar/B738/airstairs_hide',
      'laminar/B738/hud_disable',
      'laminar/B738/layout_0_hide',
    ]);
  });

  it('is empty for an aircraft that hides nothing', () => {
    expect(addonPartSwitches([model(part(), part())])).toEqual([]);
  });
});

describe('addonPartLabel', () => {
  it.each([
    // Zibo 737 (B737-800X 4.05)
    ['laminar/B738/airstairs_hide', 'Airstairs'],
    ['laminar/B738/effects/wing_ice_hide', 'Wing ice'],
    ['laminar/B738/layout_0_hide', 'Layout 0'],
    ['laminar/B738/fd_cam_disable', 'Fd cam'],
    ['laminar/B738/effect/gauges_reflection', 'Gauges reflection'],
    ['laminar/B738/kill_old_mcp', 'Old mcp'],
    ['laminar/B738/arrow_3d/kill', 'Arrow 3d'],
    ['laminar/B738/arrow_3d/kill2', 'Arrow 3d 2'],
    // UH-60M XP12
    ['uh60m/kill/gears', 'Gears'],
    // Laminar's F-14D
    ['laminar/f14/control/kill_AIM_54_fairing_3_obj', 'AIM 54 fairing 3'],
    // Laminar's Cessna 172: X-Plane's own dataref
    ['sim/cockpit2/switches/custom_slider_on[22]', 'Custom slider on [22]'],
  ])('names %s "%s"', (dataref, label) => {
    expect(addonPartLabel(dataref)).toBe(label);
  });
});

const ZIBO = [
  'laminar/B738/airstairs_hide',
  'laminar/B738/layout_0_hide',
  'laminar/B738/layout_1_hide',
];

describe('hiddenParts', () => {
  it("hides what the Zibo 737's plugin hides when a flight starts, and nothing else", () => {
    expect(
      hiddenParts([
        'laminar/B738/airstairs_hide',
        'laminar/B738/effects/eng_ice_hide',
        'laminar/B738/layout_0_hide',
        'laminar/B738/layout_1_hide',
        'laminar/B738/effects/passengers_1_hide',
        'laminar/B738/effects/hide_seats',
        'uh60m/kill/gears',
      ])
    ).toEqual([
      'laminar/B738/airstairs_hide',
      'laminar/B738/effects/eng_ice_hide',
      'laminar/B738/layout_1_hide',
      'laminar/B738/effects/passengers_1_hide',
    ]);
  });

  it('follows what the pilot switched, over the add-on and over drawing it all', () => {
    expect(
      hiddenParts([...ZIBO, 'uh60m/kill/gears'], {
        'laminar/B738/airstairs_hide': false,
        'laminar/B738/layout_0_hide': true,
        'uh60m/kill/gears': true,
      })
    ).toEqual(['laminar/B738/layout_0_hide', 'laminar/B738/layout_1_hide', 'uh60m/kill/gears']);
  });
});
