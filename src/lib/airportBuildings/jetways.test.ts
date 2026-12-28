import { describe, expect, it } from 'vitest';
import { jetwayModelFile, jetwayPose, parseJetways } from './jetways';

// LFML (Marseille Provence), Global Airports apt.dat, X-Plane 12.
const LFML = `1300 43.43889 5.22430 74.6 gate jets A1
1500 43.4390514 5.2242606 74.6 0 1 74.6 18.17 356.8
1500 43.4384273 5.2234459 198.6 3 12 198.6 13.60 112.6
1500 43.43 5.22 abc 0 1 74.6 18.17 356.8
`;

describe('parseJetways', () => {
  it('reads the jet bridge rows of an airport', () => {
    const jetways = parseJetways(LFML);
    expect(jetways).toHaveLength(2);
    expect(jetways[0]).toEqual({
      latitude: 43.4390514,
      longitude: 5.2242606,
      heading: 74.6,
      style: 0,
      size: 1,
      tunnelLengthM: 18.17,
      cabinHeading: 356.8,
    });
    // Size 12 is size 2 on the taller rotunda.
    expect(jetways[1]?.size).toBe(2);
  });

  it('names the model by colour, walls and length', () => {
    const [light, dark] = parseJetways(LFML);
    expect(light && jetwayModelFile(light)).toBe('jetway_1s_3t_14-29.obj');
    expect(dark && jetwayModelFile(dark)).toBe('jetway_2g_3t_17-38.obj');
  });

  it('parks the tunnel at its length and the cabin left of it', () => {
    const [first, second] = parseJetways(LFML);
    const pose = first ? jetwayPose(first) : {};
    expect(pose['sim/graphics/animation/jetways/jw_tunnel_extension']).toBeCloseTo(18.17);
    expect(pose['sim/graphics/animation/jetways/jw_cabin_rotation']).toBeCloseTo(-77.8);
    // 13.6 m is shorter than a 17 to 38 m tunnel goes.
    const short = second ? jetwayPose(second) : {};
    expect(short['sim/graphics/animation/jetways/jw_tunnel_extension']).toBe(17);
  });
});
