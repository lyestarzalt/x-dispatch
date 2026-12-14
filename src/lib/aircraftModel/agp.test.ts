import { describe, expect, it } from 'vitest';
import { parseAgp } from './agp';

// Lines of Laminar's `hangar_88x86_1_open.agp` (X-Plane 12): the hangar, a ceiling light, a wall light.
const HANGAR = [
  'A',
  '1000',
  'AG_POINT',
  'TEXTURE_SCALE 2048 1024',
  'OBJECT app_hangar1_door1.obj',
  'OBJECT app_hangar1_int2.obj',
  'OBJECT lib/airport/Common_Elements/Parking/Bollard.obj',
  'OBJECT light2_ceil.obj',
  'TEXTURE_WIDTH 552.773',
  'TILE 495.0 27.0 824.0 404.0',
  'ROTATION 0',
  'OBJ_GRADED 659.5 40.622 0.0 1 1 1',
  'OBJ_DRAPED 684.694 359.82 90.046 2 4 5',
  'OBJ_DELTA 581.696 94.742 270.0 18.5 3 5 5',
  'ANCHOR_PT 659.5 33.259',
].join('\r\n');

describe('parseAgp', () => {
  it('places each object in metres from the anchor, north as negative z', () => {
    const [hangar, bollard, light] = parseAgp(HANGAR);
    // 552.773 m across 2048 px: 0.2699 m a pixel.
    expect(hangar).toMatchObject({ object: 'app_hangar1_int2.obj', height: 0, heading: 0 });
    expect(hangar?.x).toBeCloseTo(0, 6);
    expect(hangar?.z).toBeCloseTo(-1.987, 3);
    expect(bollard?.object).toBe('lib/airport/Common_Elements/Parking/Bollard.obj');
    expect(bollard?.heading).toBeCloseTo(90.046, 6);
    expect(light).toMatchObject({ object: 'light2_ceil.obj', height: 18.5, heading: 270 });
    expect(light?.x).toBeCloseTo(-21.0, 1);
    expect(light?.z).toBeCloseTo(-16.595, 2);
  });

  it('gives nothing for a file without a scale or an anchor', () => {
    expect(parseAgp('A\n1000\nAG_POINT\nOBJECT a.obj\nTILE 0 0 1 1\nOBJ_GRADED 1 1 0 0')).toEqual(
      []
    );
  });
});
