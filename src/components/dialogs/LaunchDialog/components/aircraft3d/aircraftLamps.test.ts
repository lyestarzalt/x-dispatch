import { Mesh, PerspectiveCamera, SpotLight } from 'three';
import { describe, expect, it } from 'vitest';
import type { AircraftLight } from '@/types/aircraftModel';
import { LAMP_LAYER, buildAircraftLamps } from './aircraftLamps';

const lamp = (given: Partial<AircraftLight>): AircraftLight => ({
  kind: 'beacon',
  position: [0, -1, 0],
  color: [1, 0, 0],
  intensity: 15000,
  direction: null,
  coneCos: -1,
  ...given,
});

describe('buildAircraftLamps', () => {
  // The floor mirror blurred a beacon of 2 million cd/m² through its mipmaps and washed the
  // floor red under the whole aircraft at every flash.
  it('keeps the lamp discs out of a camera that has not asked for them, as the floor mirror', () => {
    const built = buildAircraftLamps([
      lamp({}),
      lamp({ kind: 'landing', intensity: 200000, direction: [0, 0, -1], coneCos: 0.9 }),
    ]);
    if (!built) throw new Error('no lamps');
    const discs = built.object.children.find((child) => child instanceof Mesh);
    if (!discs) throw new Error('no discs');
    const mirror = new PerspectiveCamera();
    const view = new PerspectiveCamera();
    view.layers.enable(LAMP_LAYER);
    expect(discs.layers.test(mirror.layers)).toBe(false);
    expect(discs.layers.test(view.layers)).toBe(true);
    // A beam is a light: it still lights the floor, and the floor shades its reflection.
    const beam = built.object.children.find((child) => child instanceof SpotLight);
    expect(beam?.layers.test(mirror.layers)).toBe(true);
    built.dispose();
  });
});
