import { describe, expect, it } from 'vitest';
import { flashLevel, parseLightTable, resolveLight } from './lightTable';

/** Lines as they stand in X-Plane 12's `lights.txt`. */
const TABLE = parseLightTable(
  [
    '# a comment',
    'TEXTURE 1000_lights_close.dds',
    'LIGHT_PARAM_DEF\tspot_params_sp_pm\t9\tR\t\tG\t\tB\t\tA\t\tINTENSITY\t\t\tDX\t\tDY\t\tDZ\t\tWIDTH',
    'SPILL_HW_DIR\tspot_params_sp_pm\t\tR\t\tG\t\tB\t\tA\t\tINTENSITY\t\t\tDX\t\tDY\t\tDZ\t\tWIDTH\t\t\t\t\t\t\t0',
    'LIGHT_PARAM_DEF\tspot_params_bb_pm\t8\tR\t\tG\t\tB\t\t\t\tINTENSITY\t\t\tDX\t\tDY\t\tDZ\t\tWIDTH',
    'BILLBOARD_HW\tspot_params_bb_pm\t\tR\t\tG\t\tB\t\t1.0\t\tINTENSITY\t2 5\t2\tDX\t\tDY\t\tDZ\t\tWIDTH\t0\t\t0\t\t0\t\t0',
    'BILLBOARD_HW\ttaxi_g\t\t\t0.0\t\t1.36\t0.35\t1.0\t\t130cd\t\t1 7\t1\t0.0\t\t0.087\t0.996\t0.866\t0\t\t0\t\t0\t\t1',
    'SPILL_HW_DIR\ttaxi_g\t\t\t0.0\t\t1.36\t0.35\t0.4\t\t130cd\t\t\t\t0.0\t\t0.087\t0.996\t0.866\t\t\t\t\t\t\t1',
    'SPILL_GND\t\ttaxi_g_halo\t\t\t0.7\t1\t5\t4',
    'BILLBOARD_HW old_light 1 1 1 1 0.8 1 0 0 0 0 0 1 0 0 0 1',
    'BILLBOARD_SW worked 1 1 1 1 100cd 1 6 5 0 0 0 1 sim/some/dataref',
  ].join('\n')
);

describe('resolveLight', () => {
  it("fills a spot's own values in: colour, candela, direction, beam", () => {
    const spot = resolveLight(TABLE, 'spot_params_sp_pm', [
      '1',
      '0.46',
      '0.17',
      '1',
      '60000cd',
      '0.35355344',
      '-0.86602545',
      '-0.35355341',
      '0.5',
    ]);
    expect(spot?.seen).toEqual([]);
    expect(spot?.thrown).toHaveLength(1);
    const thrown = spot?.thrown[0];
    expect(thrown?.color).toEqual([1, 0.46, 0.17]);
    expect(thrown?.intensity).toBe(60000);
    expect(thrown?.direction?.[1]).toBeCloseTo(-0.866, 3);
    expect(thrown?.width).toBe(0.5);
    expect(thrown?.byDay).toBe(false);
  });

  it('reads the lamp as seen apart from the light it throws', () => {
    const lamp = resolveLight(TABLE, 'spot_params_bb_pm', [
      '1',
      '0',
      '0',
      '500cd',
      '0',
      '0',
      '0',
      '1',
    ]);
    expect(lamp?.thrown).toEqual([]);
    expect(lamp?.seen[0]).toMatchObject({ color: [1, 0, 0], intensity: 500, direction: null });
  });

  it('takes a named light whole from the table, its dimmer applied to what it throws', () => {
    const green = resolveLight(TABLE, 'taxi_g', []);
    expect(green?.seen[0]).toMatchObject({ intensity: 130, width: 0.866, byDay: true });
    expect(green?.seen[0]?.direction?.[2]).toBeCloseTo(0.996, 2);
    expect(green?.thrown[0]?.intensity).toBeCloseTo(52, 6);
  });

  it('leaves out ground halos, lights with no candela and lights worked by a dataref', () => {
    expect(resolveLight(TABLE, 'taxi_g_halo', [])).toBeNull();
    expect(resolveLight(TABLE, 'old_light', [])).toEqual({ seen: [], thrown: [] });
    expect(resolveLight(TABLE, 'worked', [])).toBeNull();
    expect(resolveLight(TABLE, 'not_there', [])).toBeNull();
  });
});

describe('flashLevel', () => {
  it('pulses from dark to full and back at an amplitude of 1', () => {
    const flash = { frequency: 1, phase: 0, amplitude: 1 };
    expect(flashLevel(flash, 0)).toBe(0);
    expect(flashLevel(flash, 0.5)).toBe(1);
    expect(flashLevel(flash, 0.25)).toBeCloseTo(0.5, 6);
  });

  it('is a short strobe at a large amplitude and a square wave over 1000', () => {
    expect(flashLevel({ frequency: 1, phase: 0, amplitude: 10 }, 0.25)).toBe(0);
    expect(flashLevel({ frequency: 1, phase: 0, amplitude: 10 }, 0.5)).toBe(1);
    expect(flashLevel({ frequency: 2, phase: 0, amplitude: 1250 }, 0.1)).toBe(1);
    expect(flashLevel({ frequency: 2, phase: 0, amplitude: 1250 }, 0.2)).toBe(0);
  });

  it('never goes fully dark below an amplitude of 1', () => {
    expect(flashLevel({ frequency: 1, phase: 0, amplitude: 0.5 }, 0)).toBe(0.5);
  });
});
