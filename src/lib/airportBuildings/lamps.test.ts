import { Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { parseLightTable } from '@/lib/aircraftModel/lightTable';
import type { Obj8Light } from '@/lib/aircraftModel/obj8';
import { LAMP_NUMBERS } from './lightPools';
import { lampsOf } from './loadAirportScene';

// Two lines in the shape of X-Plane's lights.txt: a green taxiway light and a red tail light.
const TABLE = parseLightTable(
  [
    'BILLBOARD_HW\ttaxi_g\t\t\t0.0\t\t1.36\t0.35\t1.0\t\t130cd\t\t1 7\t1\t0.0\t\t0.087\t0.996\t0.866\t0\t\t0\t\t0\t\t1',
    'BILLBOARD_HW\ttaillight\t\t\t0.9\t\t0.02\t0\t\t1\t\t375cd\t\t1 6 6\t0\t\t0\t\t1.0\t\t-0.4\t0\t\t0\t\t0\t\t0',
  ].join('\n')
);

function light(name: string, position: [number, number, number]): Obj8Light {
  return { name, position, params: [], orientation: new Matrix4(), part: null, spin: null };
}

describe('lampsOf', () => {
  it('gives each lamp its place and its colour from the light table, brightest channel at 1', () => {
    const lamps = lampsOf(
      { lights: [light('taxi_g', [0, 12, 0]), light('taillight', [5, 8, 0])] },
      TABLE
    );
    expect(lamps).toHaveLength(2 * LAMP_NUMBERS);
    expect([...lamps.subarray(0, 3)]).toEqual([0, 12, 0]);
    expect(lamps[3]).toBe(0);
    expect(lamps[4]).toBe(1);
    expect(lamps[5]).toBeCloseTo(0.35 / 1.36);
    // The tail light is red.
    expect(lamps[LAMP_NUMBERS + 3]).toBe(1);
    expect(lamps[LAMP_NUMBERS + 4]).toBeCloseTo(0.02 / 0.9);
    // Neither throws light: no beam.
    expect([...lamps.subarray(6, 10)]).toEqual([0, 0, 0, 0]);
  });

  it('counts lights within a metre of each other as one lamp', () => {
    const lamps = lampsOf(
      { lights: [light('taxi_g', [0, 12, 0]), light('taillight', [0.3, 12, 0])] },
      TABLE
    );
    expect(lamps).toHaveLength(LAMP_NUMBERS);
  });

  it('gives a lamp the beam the table says it throws, turned as the object turns the light', () => {
    // A spill light in the shape of lights.txt: white, 20000 cd, straight down, 30 degrees each side.
    const table = parseLightTable(
      [
        'BILLBOARD_HW\ttaxi_g\t\t\t0.0\t\t1.36\t0.35\t1.0\t\t130cd\t\t1 7\t1\t0.0\t\t0.087\t0.996\t0.866\t0\t\t0\t\t0\t\t1',
        'SPILL_HW_DIR\ttaxi_g\t\t\t1\t1\t1\t1\t20000cd\t0\t-1\t0\t0.866\t0',
      ].join('\n')
    );
    const tipped = light('taxi_g', [0, 12, 0]);
    // The object lays the lamp on its side: what pointed down now points east.
    tipped.orientation = new Matrix4().makeRotationZ(Math.PI / 2);
    const lamps = lampsOf({ lights: [tipped] }, table);
    expect(lamps).toHaveLength(LAMP_NUMBERS);
    // Its colour is what is seen of it, green; its beam points east.
    expect(lamps[4]).toBe(1);
    expect(lamps[6]).toBeCloseTo(1);
    expect(lamps[7]).toBeCloseTo(0);
    expect(lamps[9]).toBeCloseTo(0.866);
  });

  it('leaves out a light the table does not have', () => {
    expect(lampsOf({ lights: [light('not_in_table', [0, 1, 0])] }, TABLE)).toHaveLength(0);
  });
});
