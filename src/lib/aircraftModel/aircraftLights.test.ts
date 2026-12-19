import { describe, expect, it } from 'vitest';
import { decodeAircraftLight, decodeAircraftLights } from './aircraftLights';
import { parseObj8 } from './obj8';

function lamps(...lines: string[]) {
  return parseObj8(lines.join('\n')).lights.map(decodeAircraftLight);
}

describe('decodeAircraftLight', () => {
  it('reads colour, candela, aim and beam from an X-Plane 12 light', () => {
    // Cessna 172 SP left wingtip navigation light and left landing light.
    const [nav, landing] = lamps(
      'LIGHT_PARAM airplane_nav_bb -5.3884382 0.7777161 0.83020508 1 0 0 0 250cd -0.90630776 -0.00000007 -0.42261827 0.4617486',
      'LIGHT_PARAM airplane_landing_bb -2.7674057 0.71201307 0.61307102 1 1 1 0 200000cd 0 -0.17364822 -0.98480779 0.97629601'
    );
    expect(nav).toMatchObject({ kind: 'navigation', color: [1, 0, 0], intensity: 250 });
    expect(nav?.position[0]).toBeCloseTo(-5.3884);
    expect(nav?.direction?.[0]).toBeCloseTo(-0.9063);
    expect(nav?.coneCos).toBeCloseTo(0.4617);
    expect(landing).toMatchObject({ kind: 'landing', intensity: 200000 });
    expect(landing?.direction?.[2]).toBeCloseTo(-0.9848);
  });

  it('turns the aim with the animation the light sits in', () => {
    const [taxi] = lamps(
      'ANIM_begin',
      'ANIM_rotate 0 1 0 90 90 0 1 none',
      'LIGHT_PARAM airplane_taxi_bb 0 0 0 1 1 1 0 50000cd 0 0 -1 0.97',
      'ANIM_end'
    );
    expect(taxi?.direction?.[0]).toBeCloseTo(-1);
    expect(taxi?.direction?.[2]).toBeCloseTo(0);
  });

  it('reads strobes, in both forms', () => {
    // Cessna 172 SP wingtip strobe; XFER H145 tail strobe.
    const [modern, older] = lamps(
      'LIGHT_PARAM airplane_strobe_bb -5.48 0.72 1.11 1 1 1 0 5000cd -0.96 -0.25 0 0.087',
      'LIGHT_PARAM airplane_strobe_omni -0.005788 3.008980 14.567200 0 0 0 2 0.5'
    );
    expect(modern).toMatchObject({ kind: 'strobe', intensity: 5000 });
    expect(older).toMatchObject({ kind: 'strobe', color: [1, 1, 1], direction: null });
  });

  it('gives an older lamp its colour, shining all round at no stated intensity', () => {
    // UH-60 and H145 forms: sided navigation lights, a landing lamp's core, a beacon.
    const [left, right, tail, landing, beacon, named] = lamps(
      'LIGHT_PARAM airplane_nav_left_size -1.333170 0.584918 9.735520 0.40 -1.00',
      'LIGHT_PARAM airplane_nav_right_size 1.333170 0.584918 9.735520 0.40 1.00',
      'LIGHT_PARAM airplane_nav_tail_size 0.00000 0.26500 10.54355 0.3 0.4',
      'LIGHT_PARAM airplane_landing_core -0.278892 -1.153860 2.204600 1.00 1.00 1.00 2.00 3.50',
      'LIGHT_PARAM airplane_beacon_strobe -0.005866 3.012970 14.567200 0.180000 1.000000',
      'LIGHT_NAMED airplane_nav_left -18.868969 0.422812 -12.299906'
    );
    expect(left?.color[0]).toBe(1);
    expect(right?.color[1]).toBe(1);
    expect(tail?.color).toEqual([1, 0.655, 0.554]);
    expect(landing).toMatchObject({ kind: 'landing', color: [1, 1, 1] });
    expect(beacon).toMatchObject({ kind: 'beacon', color: [1, 0, 0] });
    expect(named?.kind).toBe('navigation');
    for (const lamp of [left, right, tail, landing, beacon, named]) {
      expect(lamp).toMatchObject({ intensity: null, direction: null, coneCos: -1 });
    }
  });

  it('leaves out spill twins and lights only the aircraft knows the use of', () => {
    expect(
      lamps(
        'LIGHT_PARAM airplane_nav_pm -5.38 0.77 0.83 1 0 0 0 250cd -0.9 0 -0.42 0.46',
        'LIGHT_PARAM airplane_generic_bb 0 0 0 1 1 1 3 800cd 0 -1 0 0.5',
        'LIGHT_PARAM airplane_landing_glow -0.27 -1.15 2.2 1 1 1 2 3.5',
        'LIGHT_PARAM airplane_taxi_sp -0.27 -1.15 2.2 1 1 1 2 3.5 0.5',
        'LIGHT_PARAM airplane_landing_bb 0 0 0 1 1'
      )
    ).toEqual([null, null, null, null, null]);
  });
});

describe('decodeAircraftLights', () => {
  it('aims an older landing or taxi lamp along the beam its spill twin throws', () => {
    // UH-60M lights_out_xp12.obj: the landing light, and a lamp with no spill of its own.
    const [landing, bare, ...rest] = decodeAircraftLights(
      parseObj8(
        [
          'LIGHT_PARAM airplane_landing_core -0.640047 -0.563722 1.444540 0 0 -1 0 0.6',
          'LIGHT_PARAM airplane_landing_glow -0.640047 -0.563722 1.444540 0 0 -1 0 0.6',
          'LIGHT_PARAM airplane_landing_sp -0.640047 -0.563722 1.444540 1 1 1 0 320 0.8',
          'LIGHT_PARAM airplane_taxi_core 0.631292 -0.571604 1.418480 0 0 -1 0 0.6',
        ].join('\n')
      ).lights
    );
    expect(rest).toEqual([]);
    // lights.txt: `SPILL_SW airplane_landing_sp R G B INDEX SIZE 0 0 -1 WIDTH`.
    expect(landing).toMatchObject({ kind: 'landing', intensity: null, coneCos: 0.8 });
    expect(landing?.direction).toEqual([0, 0, -1]);
    expect(bare).toMatchObject({ kind: 'taxi', direction: null, coneCos: -1 });
  });

  it('turns that beam with the animation that stows the lamp', () => {
    // The same landing light inside its own animation, at rest: folded up, facing the ground.
    const [landing] = decodeAircraftLights(
      parseObj8(
        [
          'ANIM_begin',
          'ANIM_rotate 1 0 0 -90 -30 0 1 uh60m/lights/ldg_lt_on',
          'LIGHT_PARAM airplane_landing_core -0.640047 -0.563722 1.444540 0 0 -1 0 0.6',
          'LIGHT_PARAM airplane_landing_sp -0.640047 -0.563722 1.444540 1 1 1 0 320 0.8',
          'ANIM_end',
        ].join('\n')
      ).lights
    );
    expect(landing?.direction?.[1]).toBeCloseTo(-1);
    expect(landing?.direction?.[2]).toBeCloseTo(0);
  });
});
